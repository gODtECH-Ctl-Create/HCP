import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthPrincipal } from "../auth/types.js";
import type { AppDatabase } from "../database/app-database.js";
import { recordAuditEvent } from "../services/audit-service.js";
import {
  IdentityResolutionError,
  resolveHcpAccount,
} from "../services/identity-service.js";

interface ProfileRouteOptions {
  database: AppDatabase;
}

const AddressSchema = z.object({
  line1: z.string().trim().max(160).optional(),
  line2: z.string().trim().max(160).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  country: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(20).optional(),
}).strict();

const EmergencyContactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  relationship: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(7).max(30),
}).strict();

const PatientProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().min(7).max(30).optional(),
  dateOfBirth: z.string().date().optional(),
  sexAtBirth: z.enum(["female", "male", "intersex", "unknown", "not_disclosed"]).optional(),
  address: AddressSchema.optional(),
  emergencyContact: EmergencyContactSchema.optional(),
}).strict();

const ProfessionalApplicationSchema = z.object({
  registrationBody: z.string().trim().min(2).max(160),
  registrationNumber: z.string().trim().min(3).max(100),
  bio: z.string().trim().max(1200).optional(),
  consultationModes: z.array(z.enum(["video", "chat"])).min(1).max(2).default(["chat"]),
}).strict();

const ProfessionalProfilePatchSchema = z.object({
  bio: z.string().trim().max(1200).nullable().optional(),
  consultationModes: z.array(z.enum(["video", "chat"])).min(1).max(2).optional(),
}).strict();

function principalOf(request: FastifyRequest): AuthPrincipal {
  if (!request.authPrincipal) {
    throw new Error("Authenticated principal is missing from the request.");
  }
  return request.authPrincipal;
}

function sendError(
  reply: { code(statusCode: number): { send(payload: unknown): unknown } },
  statusCode: number,
  code: string,
  message: string,
) {
  return reply.code(statusCode).send({ error: { code, message } });
}

async function accountFor(
  database: AppDatabase,
  principal: AuthPrincipal,
) {
  try {
    return await resolveHcpAccount(database, principal);
  } catch (error) {
    if (error instanceof IdentityResolutionError) {
      throw error;
    }
    throw error;
  }
}

const profileRoutes: FastifyPluginAsync<ProfileRouteOptions> = async (
  app,
  { database },
) => {
  app.get("/v1/me", async (request, reply) => {
    let account;
    try {
      account = await accountFor(database, principalOf(request));
    } catch (error) {
      if (error instanceof IdentityResolutionError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      throw error;
    }

    const result = await database.query<{
      is_patient: boolean;
      is_professional: boolean;
      professional_status: string | null;
    }>(
      `SELECT
         EXISTS (SELECT 1 FROM patient_profiles WHERE user_id = $1) AS is_patient,
         EXISTS (SELECT 1 FROM professional_profiles WHERE user_id = $1) AS is_professional,
         (SELECT practice_status FROM professional_profiles WHERE user_id = $1) AS professional_status`,
      [account.id],
    );

    return {
      account: {
        id: account.id,
        email: account.email,
        displayName: account.display_name,
        phone: account.phone,
        status: account.account_status,
      },
      profiles: {
        patient: result.rows[0]?.is_patient ?? false,
        professional: result.rows[0]?.is_professional ?? false,
        professionalStatus: result.rows[0]?.professional_status ?? null,
      },
    };
  });

  app.post("/v1/patient/profile", async (request, reply) => {
    const parsed = PatientProfileSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, "VALIDATION_FAILED", "Check the patient profile fields and try again.");
    }

    let account;
    try {
      account = await accountFor(database, principalOf(request));
    } catch (error) {
      if (error instanceof IdentityResolutionError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      throw error;
    }

    const data = parsed.data;
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT user_id FROM patient_profiles WHERE user_id = $1 FOR UPDATE",
        [account.id],
      );
      if (existing.rowCount) {
        await client.query("ROLLBACK");
        return sendError(reply, 409, "PROFILE_ALREADY_EXISTS", "A patient profile already exists. Use PATCH to update it.");
      }

      if (data.displayName || data.phone) {
        await client.query(
          `UPDATE user_accounts
           SET display_name = COALESCE($2, display_name),
               phone = COALESCE($3, phone),
               updated_at = now()
           WHERE id = $1`,
          [account.id, data.displayName ?? null, data.phone ?? null],
        );
      }

      await client.query(
        `INSERT INTO patient_profiles
          (user_id, date_of_birth, sex_at_birth, address, emergency_contact)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
        [
          account.id,
          data.dateOfBirth ?? null,
          data.sexAtBirth ?? null,
          JSON.stringify(data.address ?? {}),
          JSON.stringify(data.emergencyContact ?? {}),
        ],
      );
      await recordAuditEvent(client, {
        actorUserId: account.id,
        subjectUserId: account.id,
        eventType: "patient_profile.created",
        resourceType: "patient_profile",
        resourceId: account.id,
        metadata: { fieldsProvided: Object.keys(data).sort().join(",") },
      });
      await client.query("COMMIT");
      return reply.code(201).send({ status: "created", userId: account.id });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error && typeof error === "object" && "code" in error && error.code === "23505") {
        return sendError(reply, 409, "PROFILE_ALREADY_EXISTS", "A patient profile already exists.");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/v1/patient/profile", async (request, reply) => {
    const account = await accountFor(database, principalOf(request));
    const result = await database.query(
      `SELECT ua.display_name, ua.email, ua.phone,
              pp.date_of_birth, pp.sex_at_birth, pp.address, pp.emergency_contact,
              pp.created_at, pp.updated_at
       FROM patient_profiles pp
       JOIN user_accounts ua ON ua.id = pp.user_id
       WHERE pp.user_id = $1`,
      [account.id],
    );
    if (!result.rows[0]) {
      return sendError(reply, 404, "PATIENT_PROFILE_NOT_FOUND", "Complete patient onboarding to create your profile.");
    }
    return { profile: result.rows[0] };
  });

  app.patch("/v1/patient/profile", async (request, reply) => {
    const parsed = PatientProfileSchema.partial().safeParse(request.body ?? {});
    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      return sendError(reply, 400, "VALIDATION_FAILED", "Provide at least one valid patient profile field.");
    }

    const account = await accountFor(database, principalOf(request));
    const data = parsed.data;
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT user_id FROM patient_profiles WHERE user_id = $1 FOR UPDATE",
        [account.id],
      );
      if (!existing.rowCount) {
        await client.query("ROLLBACK");
        return sendError(reply, 404, "PATIENT_PROFILE_NOT_FOUND", "Create your patient profile before updating it.");
      }

      if (data.displayName !== undefined || data.phone !== undefined) {
        await client.query(
          `UPDATE user_accounts
           SET display_name = COALESCE($2, display_name),
               phone = COALESCE($3, phone),
               updated_at = now()
           WHERE id = $1`,
          [account.id, data.displayName ?? null, data.phone ?? null],
        );
      }

      await client.query(
        `UPDATE patient_profiles
         SET date_of_birth = CASE WHEN $2::boolean THEN $3::date ELSE date_of_birth END,
             sex_at_birth = CASE WHEN $4::boolean THEN $5::text ELSE sex_at_birth END,
             address = CASE WHEN $6::boolean THEN $7::jsonb ELSE address END,
             emergency_contact = CASE WHEN $8::boolean THEN $9::jsonb ELSE emergency_contact END,
             updated_at = now()
         WHERE user_id = $1`,
        [
          account.id,
          data.dateOfBirth !== undefined,
          data.dateOfBirth ?? null,
          data.sexAtBirth !== undefined,
          data.sexAtBirth ?? null,
          data.address !== undefined,
          data.address ? JSON.stringify(data.address) : null,
          data.emergencyContact !== undefined,
          data.emergencyContact ? JSON.stringify(data.emergencyContact) : null,
        ],
      );
      await recordAuditEvent(client, {
        actorUserId: account.id,
        subjectUserId: account.id,
        eventType: "patient_profile.updated",
        resourceType: "patient_profile",
        resourceId: account.id,
        metadata: { fieldsUpdated: Object.keys(data).sort().join(",") },
      });
      await client.query("COMMIT");
      return { status: "updated" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/v1/professional/profile", async (request, reply) => {
    const parsed = ProfessionalApplicationSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, "VALIDATION_FAILED", "Check the professional application fields and try again.");
    }

    const account = await accountFor(database, principalOf(request));
    const data = parsed.data;
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT user_id FROM professional_profiles WHERE user_id = $1 FOR UPDATE",
        [account.id],
      );
      if (existing.rowCount) {
        await client.query("ROLLBACK");
        return sendError(reply, 409, "PROFESSIONAL_PROFILE_ALREADY_EXISTS", "A professional application already exists.");
      }

      await client.query(
        `INSERT INTO professional_profiles
          (user_id, professional_type, registration_body, registration_number,
           practice_status, bio, consultation_modes, accepting_immediate_requests)
         VALUES ($1, 'general_doctor', $2, $3, 'pending_verification', $4, $5, false)`,
        [
          account.id,
          data.registrationBody,
          data.registrationNumber,
          data.bio ?? null,
          data.consultationModes,
        ],
      );

      await client.query(
        `INSERT INTO professional_credentials
          (professional_user_id, credential_type, issuer, credential_reference, verification_status)
         VALUES ($1, 'medical_license', $2, $3, 'pending')`,
        [account.id, data.registrationBody, data.registrationNumber],
      );

      await recordAuditEvent(client, {
        actorUserId: account.id,
        subjectUserId: account.id,
        eventType: "professional_application.submitted",
        resourceType: "professional_profile",
        resourceId: account.id,
        metadata: {
          professionalType: "general_doctor",
          practiceStatus: "pending_verification",
        },
      });
      await client.query("COMMIT");
      return reply.code(201).send({
        status: "submitted",
        practiceStatus: "pending_verification",
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error && typeof error === "object" && "code" in error && error.code === "23505") {
        return sendError(reply, 409, "PROFESSIONAL_PROFILE_ALREADY_EXISTS", "A professional application already exists.");
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/v1/professional/profile", async (request, reply) => {
    const account = await accountFor(database, principalOf(request));
    const result = await database.query(
      `SELECT user_id, professional_type, registration_body, registration_number,
              practice_status, bio, consultation_modes, accepting_immediate_requests,
              max_concurrent_consultations, created_at, updated_at
       FROM professional_profiles
       WHERE user_id = $1`,
      [account.id],
    );
    if (!result.rows[0]) {
      return sendError(reply, 404, "PROFESSIONAL_PROFILE_NOT_FOUND", "Submit a professional application to create your profile.");
    }

    const credentials = await database.query(
      `SELECT id, credential_type, issuer, credential_reference,
              issued_on, expires_on, verification_status, verified_at, created_at
       FROM professional_credentials
       WHERE professional_user_id = $1
       ORDER BY created_at ASC`,
      [account.id],
    );

    return { profile: result.rows[0], credentials: credentials.rows };
  });

  app.patch("/v1/professional/profile", async (request, reply) => {
    const parsed = ProfessionalProfilePatchSchema.safeParse(request.body ?? {});
    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      return sendError(reply, 400, "VALIDATION_FAILED", "Provide at least one valid professional profile field.");
    }

    const account = await accountFor(database, principalOf(request));
    const data = parsed.data;
    const result = await database.query(
      `WITH updated AS (
         UPDATE professional_profiles
         SET bio = CASE WHEN $2::boolean THEN $3::text ELSE bio END,
             consultation_modes = CASE WHEN $4::boolean THEN $5::text[] ELSE consultation_modes END,
             updated_at = now()
         WHERE user_id = $1
         RETURNING user_id, professional_type, registration_body, registration_number,
                   practice_status, bio, consultation_modes, accepting_immediate_requests,
                   max_concurrent_consultations, updated_at
       ),
       audit AS (
         INSERT INTO audit_events
           (actor_user_id, subject_user_id, event_type, resource_type, resource_id, metadata)
         SELECT $1, $1, 'professional_profile.updated', 'professional_profile', $1, $6::jsonb
         FROM updated
         RETURNING id
       )
       SELECT * FROM updated`,
      [
        account.id,
        data.bio !== undefined,
        data.bio ?? null,
        data.consultationModes !== undefined,
        data.consultationModes ?? null,
        JSON.stringify({ fieldsUpdated: Object.keys(data).sort().join(",") }),
      ],
    );
    if (!result.rows[0]) {
      return sendError(reply, 404, "PROFESSIONAL_PROFILE_NOT_FOUND", "Submit a professional application before updating your profile.");
    }
    return { profile: result.rows[0] };
  });
};

export default profileRoutes;

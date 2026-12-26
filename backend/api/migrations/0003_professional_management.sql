-- Doctor management: trusted reviewer roles and credential review metadata.
-- Apply only to the Neon development branch through the guarded migration workflow.
-- No reviewer is granted automatically. Initial reviewer grants are an audited operational action.

CREATE TABLE admin_user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('professional_verifier', 'platform_admin')),
  granted_by uuid REFERENCES user_accounts(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE UNIQUE INDEX admin_user_roles_one_active_role
  ON admin_user_roles(user_id, role)
  WHERE revoked_at IS NULL;

CREATE INDEX admin_user_roles_active_lookup
  ON admin_user_roles(user_id, role)
  WHERE revoked_at IS NULL;

ALTER TABLE professional_credentials
  ADD COLUMN reviewed_by uuid REFERENCES user_accounts(id) ON DELETE RESTRICT,
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN review_note text;

COMMENT ON TABLE admin_user_roles IS
  'Privileged operational roles. Never grant these through public application APIs.';
COMMENT ON COLUMN professional_credentials.review_note IS
  'Administrative decision note. Do not include patient or unrelated sensitive information.';

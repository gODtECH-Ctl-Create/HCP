export interface AuthPrincipal {
  subject: string;
  email: string;
  name: string | null;
}

export interface TokenVerifier {
  verify(token: string): Promise<AuthPrincipal | null>;
}

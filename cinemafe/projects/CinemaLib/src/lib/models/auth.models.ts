import { IdentityServiceAgent } from '../services/identity-http.service';

/**
 * The auth shapes the store carries are exactly what the identity API returns, so they are the
 * generated NSwag contracts rather than a second, hand-kept copy that had drifted from it
 * (`userTypeId` typed as a number where the backend returns a GUID, `requiresTwoFactor` missing).
 */
export type LoginRequest = IdentityServiceAgent.ILoginRequest;
export type RegisterRequest = IdentityServiceAgent.IRegisterRequest;
export type UserProfile = IdentityServiceAgent.IUserDTO;

/** Structural twin of `IAuthResponse`: that one types `user` as the *class* `UserDTO`. */
export interface AuthResponse extends Omit<IdentityServiceAgent.IAuthResponse, 'user'> {
  user?: UserProfile;
}

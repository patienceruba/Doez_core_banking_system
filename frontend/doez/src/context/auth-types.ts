import { createContext } from "react";
import type { LoginPayload, OTPLoginPayload, FaceLoginPayload, TokenResponse, UserInfo } from "../api/auth";

export interface AuthContextType {
    token: string | null;
    user: UserInfo | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    login: (payload: LoginPayload) => Promise<TokenResponse>;
    loginWithOTP: (payload: OTPLoginPayload) => Promise<TokenResponse>;
    loginWithFace: (payload: FaceLoginPayload) => Promise<TokenResponse>;
    logout: (reason?: string) => void;
    refreshUser: () => Promise<void>;
    touchActivity: () => void;
    isIdleWarningOpen: boolean;
    idleSecondsRemaining: number;
    dismissIdleWarning: () => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

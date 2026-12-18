import { api } from "./client";

export interface LoginPayload {
    username: string;
    password: string;
    institution_id?: string;
}

export interface OTPRequestPayload {
    username_or_email: string;
    purpose?: string;
    password?: string;
    institution_id?: string;
}

export interface OTPRequestResponse {
    success: boolean;
    message: string;
    destination_masked: string;
    expires_in_seconds: number;
    resend_cooldown_seconds: number;
    debug_otp_code?: string;
}

export interface OTPLoginPayload {
    username_or_email: string;
    otp_code: string;
    institution_id?: string;
}

export interface TokenResponse {
    access_token?: string;
    refresh_token?: string;
    token_type?: string;
    expires_at?: string;
    user_id: string;
    username: string;
    institution_id?: string | null;
    requires_otp?: boolean;
    password_expired?: boolean;
    password_expiry_days_remaining?: number;
    destination_masked?: string | null;
    message?: string | null;
    debug_otp_code?: string | null;
}

export interface UserInfo {
    id: string;
    username: string;
    email?: string | null;
    profile_image?: string | null;
    physical_address?: string | null;
    is_active: boolean;
    is_admin?: boolean;
    last_login_at?: string | null;
    roles: string[];
    institution_id?: string | null;
    institution_name?: string | null;
    institution_logo?: string | null;
    institution_code?: string | null;
    subscribed_modules?: string[];
    department_id?: string | null;
    department_name?: string | null;
    employee_name?: string | null;
    permissions?: string[];
    gl_account_id?: string | null;
    gl_account_code?: string | null;
    gl_account_name?: string | null;
    is_financial_operator?: boolean;
    token_expiry_minutes?: number;
    password_expired?: boolean;
    password_expiry_days_remaining?: number;
    password_last_changed_at?: string | null;
    preferred_language?: PreferredLanguage;
}

export type PreferredLanguage = "en" | "fr";

export interface FaceBiometricReport {
    engine: string;
    face_detected: boolean;
    faces_count: number;
    verified: boolean;
    status: string;
    confidence_score: number;
    liveness_score: number;
    liveness_assessment: string;
    quality_metrics: {
        sharpness_score: number;
        brightness_mean: number;
        contrast_std: number;
        resolution: string;
        is_sharp: boolean;
        is_well_lit: boolean;
        is_good_contrast: boolean;
        iso_19794_5_compliant: boolean;
    };
    bounding_box?: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
    head_pose_angles?: {
        yaw: number;
        pitch: number;
        roll: number;
        is_frontal: boolean;
        is_left_profile: boolean;
        is_right_profile: boolean;
        is_upward_tilt: boolean;
        is_downward_tilt: boolean;
    };
    biometric_hash: string;
    embedding_dimensions: number;
    embedding_preview: number[];
    processed_at: string;
}

export interface MultiAngleCaptureItem {
    angle: "FRONTAL" | "LEFT" | "RIGHT" | "UP" | "DOWN";
    image: string;
    yaw?: number;
    pitch?: number;
    verified?: boolean;
}

export interface FaceLoginPayload {
    face_image: string;
    username_or_email?: string;
    institution_id?: string;
    multi_angle_data?: MultiAngleCaptureItem[];
    threshold?: number;
}

export interface BiometricCapabilities {
    status: string;
    engine: string;
    opencv_available: boolean;
    mediapipe_available: boolean;
    pandas_available: boolean;
    pil_available: boolean;
    numpy_available: boolean;
    features: string[];
    min_match_threshold: number;
    required_angles: string[];
}

export interface FaceUniquenessResult {
    is_unique: boolean;
    conflicting_user_id: string | null;
    conflicting_username: string | null;
    conflicting_full_name: string | null;
    similarity_percentage: number;
}

export interface PublicInstitution {
    id: string;
    name: string;
    code?: string;
    logo?: string;
    face_auth_enabled: boolean;
    subscribed_modules: string[];
}

export const AuthAPI = {
    getPublicInstitutions: () =>
        api.get<PublicInstitution[]>("/auth/institutions").then((r) => r.data),

    login: (payload: LoginPayload) =>
        api.post<TokenResponse>("/auth/login", payload).then((r) => r.data),

    requestOTP: (payload: OTPRequestPayload) =>
        api.post<OTPRequestResponse>("/auth/otp/request", payload).then((r) => r.data),

    loginWithOTP: (payload: OTPLoginPayload) =>
        api.post<TokenResponse>("/auth/otp/login", payload).then((r) => r.data),
    
    loginWithFace: (payload: FaceLoginPayload) =>
        api.post<TokenResponse>("/auth/login-face", payload).then((r) => r.data),

    getMe: (isBackground: boolean = false) =>
        api.get<UserInfo>("/auth/me", isBackground ? { headers: { "X-Background-Sync": "true" } } : undefined).then((r) => r.data),
    updatePreferredLanguage: (preferred_language: PreferredLanguage) =>
        api.patch<{ preferred_language: PreferredLanguage }>("/auth/me/language", { preferred_language }).then((r) => r.data),
    logout: (refreshToken?: string) =>
        api.post("/auth/logout", { refresh_token: refreshToken }).then((r) => r.data),
    touchSession: () =>
        api.post<{ status: string; message: string }>("/auth/touch").then((r) => r.data),

    getBiometricCapabilities: () =>
        api.get<BiometricCapabilities>("/auth/biometrics/capabilities").then((r) => r.data),

    verifyFaceBiometrics: (imageDataUrl: string, userIdHint?: string) =>
        api.post<FaceBiometricReport>("/auth/biometrics/verify-face", {
            image_data_url: imageDataUrl,
            user_id_hint: userIdHint,
        }).then((r) => r.data),

    fuseMultiAngleBiometrics: (captures: MultiAngleCaptureItem[]) =>
        api.post<any>("/auth/biometrics/fuse-multi-angle", {
            angle_captures: captures,
        }).then((r) => r.data),

    matchFaceBiometrics: (probeImage: string, enrolledImage: string, threshold: number = 80.0) =>
        api.post<any>("/auth/biometrics/match-face", {
            probe_image: probeImage,
            enrolled_image: enrolledImage,
            threshold,
        }).then((r) => r.data),

    checkFaceUniqueness: (faceImage: string, excludeUserId?: string, threshold: number = 75.0) =>
        api.post<FaceUniquenessResult>("/auth/biometrics/check-uniqueness", {
            face_image: faceImage,
            exclude_user_id: excludeUserId || null,
            threshold,
        }).then((r) => r.data),

    resetPassword: (payload: ResetPasswordPayload) =>
        api.post<{ detail: string }>("/auth/reset-password", payload).then((r) => r.data),

    changePassword: (payload: ChangePasswordPayload) =>
        api.post<{ detail: string }>("/auth/change-password", payload).then((r) => r.data),

    resetPasswordByToken: (payload: { token: string; new_password: string; confirm_password: string }) =>
        api.post<{ detail: string }>("/auth/reset-password-by-token", payload).then((r) => r.data),

    getUserPasswordHistory: (userId: string) =>
        api.get<PasswordHistoryItem[]>(`/security/passwords/${userId}/history`).then((r) => r.data),

    getMyPasswordHistory: () =>
        api.get<PasswordHistoryItem[]>("/security/passwords/me/history").then((r) => r.data),
};

export interface PasswordHistoryItem {
    id: string;
    user_id: string;
    change_reason_code: string;
    changed_at: string;
    changed_by?: string | null;
    changed_by_username?: string | null;
    changed_from_ip?: string | null;
    changed_from_agent?: string | null;
    is_current: boolean;
    created_at?: string | null;
}

export interface ResetPasswordPayload {
    user_id: string;
    new_password: string;
}

export interface ChangePasswordPayload {
    current_password: string;
    new_password: string;
    confirm_password: string;
}

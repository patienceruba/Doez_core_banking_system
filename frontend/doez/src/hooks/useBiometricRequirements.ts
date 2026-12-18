import { useState, useEffect, useCallback } from "react";
import { AuthAPI, type BiometricCapabilities } from "../api/auth";

export interface RequirementItem {
    id: string;
    label: string;
    description: string;
    satisfied: boolean;
    critical: boolean;
}

export interface BiometricRequirementsResult {
    isChecking: boolean;
    isSubscribed: boolean;
    isSatisfied: boolean;
    capabilities: BiometricCapabilities | null;
    requirements: RequirementItem[];
    checkRequirements: () => Promise<boolean>;
    errorMessage: string | null;
}

export const useBiometricRequirements = (): BiometricRequirementsResult => {
    const [isChecking, setIsChecking] = useState(true);
    const [isSubscribed, setIsSubscribed] = useState(false);
    const [isSatisfied, setIsSatisfied] = useState(false);
    const [capabilities, setCapabilities] = useState<BiometricCapabilities | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [requirements, setRequirements] = useState<RequirementItem[]>([
        {
            id: "INSTITUTION_SUBSCRIPTION",
            label: "Institution FACE_AUTH Module License",
            description: "The banking institution must have an active subscription for Biometric Face Auth.",
            satisfied: false,
            critical: true,
        },
        {
            id: "SECURE_CONTEXT",
            label: "Secure Browser Context (HTTPS/localhost)",
            description: "Browser requires HTTPS or localhost to access camera biometric APIs safely.",
            satisfied: false,
            critical: true,
        },
        {
            id: "MEDIA_DEVICES_API",
            label: "Hardware Camera API Support",
            description: "Browser must support navigator.mediaDevices.getUserMedia hardware interface.",
            satisfied: false,
            critical: true,
        },
        {
            id: "PHYSICAL_CAMERA",
            label: "Physical Camera Sensor Detected",
            description: "At least one connected physical webcam or video input sensor must be available.",
            satisfied: false,
            critical: true,
        },
        {
            id: "AI_BACKEND_ENGINE",
            label: "Python Computer Vision & Liveness Engine",
            description: "Core Banking Biometric Engine (OpenCV / MediaPipe / DeepFace) must be online.",
            satisfied: false,
            critical: true,
        },
    ]);

    const checkRequirements = useCallback(async (): Promise<boolean> => {
        setIsChecking(true);
        setErrorMessage(null);

        // 1. Check Institution Subscription to FACE_AUTH
        let hasSubscribedInstitution = false;
        try {
            const publicInsts = await AuthAPI.getPublicInstitutions();
            if (publicInsts && publicInsts.length > 0) {
                hasSubscribedInstitution = publicInsts.some((i) => Boolean(i.face_auth_enabled));
            }
        } catch {
            hasSubscribedInstitution = false;
        }
        setIsSubscribed(hasSubscribedInstitution);

        // If not subscribed at all, we can short-circuit early
        if (!hasSubscribedInstitution) {
            setIsSatisfied(false);
            setIsChecking(false);
            setRequirements((prev) =>
                prev.map((r) =>

                    r.id === "INSTITUTION_SUBSCRIPTION"
                        ? { ...r, satisfied: false }
                        : r
                )
            );
            return false;
        }

        // 2. Check Secure Context
        const isSecure = Boolean(
            window.isSecureContext ||
            window.location.hostname === "localhost" ||
            window.location.hostname === "127.0.0.1" ||
            window.location.protocol === "https:"
        );

        // 3. Check MediaDevices API
        const hasMediaDevices = Boolean(
            navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function"
        );

        // 4. Check Physical Camera Devices
        let hasCamera = false;
        try {
            if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
                const devices = await navigator.mediaDevices.enumerateDevices();
                hasCamera = devices.some((d) => d.kind === "videoinput");
            } else if (hasMediaDevices) {
                hasCamera = true;
            }
        } catch {
            hasCamera = hasMediaDevices;
        }

        // 5. Check Backend AI Biometrics Engine
        let engineOnline = false;
        let fetchedCaps: BiometricCapabilities | null = null;
        try {
            fetchedCaps = await AuthAPI.getBiometricCapabilities();
            engineOnline = fetchedCaps?.status === "ONLINE";
            setCapabilities(fetchedCaps);
        } catch {
            engineOnline = false;
        }

        const updated: RequirementItem[] = [
            {
                id: "INSTITUTION_SUBSCRIPTION",
                label: "Institution FACE_AUTH Module License",
                description: "The banking institution must have an active subscription for Biometric Face Auth.",
                satisfied: hasSubscribedInstitution,
                critical: true,
            },
            {
                id: "SECURE_CONTEXT",
                label: "Secure Browser Context (HTTPS/localhost)",
                description: "Browser requires HTTPS or localhost to access camera biometric APIs safely.",
                satisfied: isSecure,
                critical: true,
            },
            {
                id: "MEDIA_DEVICES_API",
                label: "Hardware Camera API Support",
                description: "Browser must support navigator.mediaDevices.getUserMedia hardware interface.",
                satisfied: hasMediaDevices,
                critical: true,
            },
            {
                id: "PHYSICAL_CAMERA",
                label: "Physical Camera Sensor Detected",
                description: "At least one connected physical webcam or video input sensor must be available.",
                satisfied: hasCamera,
                critical: true,
            },
            {
                id: "AI_BACKEND_ENGINE",
                label: "Python Computer Vision & Liveness Engine",
                description: "Core Banking Biometric Engine (OpenCV / MediaPipe / DeepFace) must be online.",
                satisfied: engineOnline,
                critical: true,
            },
        ];

        setRequirements(updated);

        const allSatisfied = updated.every((r) => !r.critical || r.satisfied);
        setIsSatisfied(allSatisfied);
        setIsChecking(false);

        if (!allSatisfied) {
            const failed = updated.filter((r) => r.critical && !r.satisfied).map((r) => r.label);
            setErrorMessage(`Face recognition disabled: ${failed.join(", ")} unsatisfied.`);
        }

        return allSatisfied;
    }, []);

    useEffect(() => {
        checkRequirements();
    }, [checkRequirements]);

    return {
        isChecking,
        isSubscribed,
        isSatisfied,
        capabilities,
        requirements,
        checkRequirements,
        errorMessage,
    };
};

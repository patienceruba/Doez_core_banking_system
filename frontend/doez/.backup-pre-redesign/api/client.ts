import axios from "axios";

export const api = axios.create({
    baseURL: "/api/v1",
    timeout: 30000,
    headers: { "Content-Type": "application/json" },
});

// Bearer token (JWT / OAuth) for get_current_active_user
api.interceptors.request.use((config) => {
    const token = localStorage.getItem("access_token");
    if (token) {
        config.headers = config.headers ?? {};
        (config.headers as any).Authorization = `Bearer ${token}`;
    }
    return config;
});

export const formatErrorMessage = (err: any): string => {
    if (!err) return "An unexpected error occurred.";
    if (typeof err === "string") return err;
    if (err.code === "ECONNABORTED" || err.message?.includes("timeout")) {
        return "Request timed out. Please check that your backend server is active and running.";
    }
    if (err.code === "ERR_NETWORK" || (!err.response && err.request)) {
        return "Unable to connect to the backend server. Please make sure the FastAPI server is running on port 8000.";
    }
    const detail = err?.response?.data?.detail ?? err?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
        return detail
            .map((item) => (typeof item === "object" ? item?.msg || JSON.stringify(item) : String(item)))
            .join(", ");
    }
    if (typeof detail === "object" && detail !== null) {
        return detail.msg || JSON.stringify(detail);
    }
    return err.message || "An unexpected error occurred.";
};

let isRefreshing = false;
let failedQueue: Array<{
    resolve: (token: string) => void;
    reject: (error: any) => void;
}> = [];

const processQueue = (error: any, token: string | null = null) => {
    failedQueue.forEach((prom) => {
        if (error) {
            prom.reject(error);
        } else if (token) {
            prom.resolve(token);
        }
    });
    failedQueue = [];
};

api.interceptors.response.use(
    (response) => response,
    async (err) => {
        err.message = formatErrorMessage(err);
        const originalRequest = err.config;

        // Auto-retry transient 503 / 502 server startup or reload errors gracefully (up to 3 attempts)
        const retry503Count = Number(originalRequest?._retry503Count || 0);
        if (
            (err?.response?.status === 503 || err?.response?.status === 502) &&
            originalRequest &&
            retry503Count < 3
        ) {
            originalRequest._retry503Count = retry503Count + 1;
            await new Promise((resolve) => setTimeout(resolve, 1000 * (retry503Count + 1)));
            return api(originalRequest);
        }

        if (
            err?.response?.status === 401 &&
            originalRequest &&
            !originalRequest._retry &&
            !originalRequest.url?.includes("/auth/login") &&
            !originalRequest.url?.includes("/auth/refresh") &&
            !originalRequest.url?.includes("/auth/logout")
        ) {
            const rawDetail = err?.response?.data?.detail;
            const isInactiveSession = typeof rawDetail === "string" && rawDetail.toLowerCase().includes("inactivity");

            if (isInactiveSession) {
                localStorage.removeItem("access_token");
                localStorage.removeItem("refresh_token");
                localStorage.removeItem("cbs_last_activity");
                window.dispatchEvent(new CustomEvent("cbs:session-expired", { detail: { reason: "inactivity" } }));
                if (!(sessionStorage.getItem("doez_active_route") || "").startsWith("/login")) {
                    window.dispatchEvent(new CustomEvent("cbs:navigate", { detail: { to: "/login?reason=inactivity" } }));
                }
                return Promise.reject(err);
            }

            const refreshToken = localStorage.getItem("refresh_token");
            if (!refreshToken) {
                localStorage.removeItem("access_token");
                localStorage.removeItem("refresh_token");
                localStorage.removeItem("cbs_last_activity");
                if (!(sessionStorage.getItem("doez_active_route") || "").startsWith("/login")) {
                    window.dispatchEvent(new CustomEvent("cbs:navigate", { detail: { to: "/login" } }));
                }
                return Promise.reject(err);
            }

            if (isRefreshing) {
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                })
                    .then((token) => {
                        originalRequest.headers.Authorization = `Bearer ${token}`;
                        return api(originalRequest);
                    })
                    .catch((error) => Promise.reject(error));
            }

            originalRequest._retry = true;
            isRefreshing = true;

            try {
                const response = await axios.post("/api/v1/auth/refresh", {
                    refresh_token: refreshToken,
                });
                const { access_token, refresh_token: newRefreshToken } = response.data;

                localStorage.setItem("access_token", access_token);
                if (newRefreshToken) {
                    localStorage.setItem("refresh_token", newRefreshToken);
                }

                api.defaults.headers.common.Authorization = `Bearer ${access_token}`;
                processQueue(null, access_token);

                originalRequest.headers.Authorization = `Bearer ${access_token}`;
                return api(originalRequest);
            } catch (refreshErr: any) {
                processQueue(refreshErr, null);
                localStorage.removeItem("access_token");
                localStorage.removeItem("refresh_token");
                localStorage.removeItem("cbs_last_activity");
                const refreshDetail = refreshErr?.response?.data?.detail;
                const wasInactive = typeof refreshDetail === "string" && refreshDetail.toLowerCase().includes("inactivity");
                window.dispatchEvent(new CustomEvent("cbs:session-expired", { detail: { reason: wasInactive ? "inactivity" : "expired" } }));
                if (!(sessionStorage.getItem("doez_active_route") || "").startsWith("/login")) {
                    window.dispatchEvent(
                        new CustomEvent("cbs:navigate", {
                            detail: { to: wasInactive ? "/login?reason=inactivity" : "/login" },
                        })
                    );
                }
                return Promise.reject(refreshErr);
            } finally {
                isRefreshing = false;
            }
        }

        return Promise.reject(err);
    }
);

// Re-export ClientAPI for convenience
export { ClientAPI } from "./clients";
export default api;
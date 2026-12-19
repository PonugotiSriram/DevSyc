const FALLBACK_BACKEND_URL = "https://devsync-backend-tbv2.onrender.com";
const rawBackendUrl = (import.meta.env.VITE_BACKEND_URL || "").trim().replace(/\/+$/, "");

export const BACKEND_URL = rawBackendUrl || FALLBACK_BACKEND_URL;
export default BACKEND_URL;

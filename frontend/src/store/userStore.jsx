import { create } from "zustand";
import axios from "axios";
import { BACKEND_URL } from "../config";

const BASE = BACKEND_URL.endsWith("/") ? BACKEND_URL : `${BACKEND_URL}/`;

const extractErrorMessage = (error, fallback) => {
  const data = error?.response?.data;
  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    return data.errors[0]?.message || data.message || fallback;
  }
  return data?.message || error?.message || fallback;
};

export const userStore = create((set) => ({
  user: null,
  setUser: (user) => set({ user }),

  sign: async (userData) => {
    const username = userData.username?.trim() || "";
    const email = userData.email?.trim().toLowerCase() || "";
    const password = userData.password || "";
    const role = userData.role || "user";

    if (!username || !email || !password) {
      return { ok: false, status: 400, message: "Please enter all the fields" };
    }
    if (username.length < 3) {
      return { ok: false, status: 400, message: "Username must be at least 3 characters long" };
    }
    if (password.length < 6) {
      return { ok: false, status: 400, message: "Password must be at least 6 characters long" };
    }

    try {
      const response = await axios.post(`${BASE}signup`, {
        username,
        email,
        password,
        role,
      });
      return {
        ok: true,
        status: response.status,
        message: response.data?.message || "User registered successfully",
        data: response.data,
      };
    } catch (error) {
      console.error(error);
      return {
        ok: false,
        status: error?.response?.status || 500,
        message: extractErrorMessage(error, "Error occurred while signing up"),
      };
    }
  },

  login: async (Udata) => {
    const email = Udata.email?.trim().toLowerCase() || "";
    const password = Udata.password || "";

    if (!email || !password) {
      return { ok: false, status: 400, message: "Please enter all the fields" };
    }

    try {
      const response = await axios.post(`${BASE}login`, { email, password });
      const data = response.data || {};
      const userObj = {
        uid: data.id,
        userId: data.userId,
        role: data.role,
        email: data.email || email,
        username: data.username || email.split("@")[0],
      };
      set({ user: userObj });
      return {
        ok: true,
        status: response.status,
        message: data.message || "User logged in",
        data,
        user: userObj,
      };
    } catch (error) {
      console.error(error);
      return {
        ok: false,
        status: error?.response?.status || 500,
        message: extractErrorMessage(error, "Error occurred while logging in"),
      };
    }
  },

  logout: () => {
    localStorage.clear();
    set({ user: null });
    window.dispatchEvent(new Event("storage"));
  },
}));


import React, { useState, useRef, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { userStore } from "../store/userStore";
import { Lock, Mail, Eye, EyeOff } from "lucide-react";
import { toast } from "react-toastify";

const Login = ({ setIsLogin }) => {
  const [formData, setFormData] = useState({ email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const nav = useNavigate();
  const { login } = userStore();
  const redirectTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const handle = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMsg("");
    setIsSubmitting(true);
    try {
      const resp = await login(formData);
      if (resp.ok && resp.data?.token) {
        const cleanEmail = resp.data.email || formData.email.trim().toLowerCase();
        const userName = String(
          resp.data.userName ||
            resp.data.username ||
            resp.data.name ||
            cleanEmail.split("@")[0] ||
            ""
        ).trim();

        localStorage.setItem("isLogin", "true");
        localStorage.setItem("email", cleanEmail);
        localStorage.setItem("userEmail", cleanEmail);
        if (userName) localStorage.setItem("userName", userName);
        localStorage.setItem("token", resp.data.token);
        if (resp.data.id) localStorage.setItem("userId", resp.data.id);
        if (resp.data.role) localStorage.setItem("role", resp.data.role);

        if (setIsLogin) setIsLogin(true);
        window.dispatchEvent(new Event("storage"));
        toast.success(resp.message || "User logged in");
        redirectTimerRef.current = setTimeout(() => {
          nav("/");
        }, 750);
      } else {
        const msg = resp.message || "Invalid email or password";
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-900 to-gray-800 px-4">
      <div className="bg-gray-900 p-8 rounded-xl shadow-lg w-96 text-white">
        <h2 className="text-3xl font-bold text-center text-purple-400">
          Login
        </h2>
        <p className="text-gray-400 text-center mt-2">
          Welcome back! Please enter your details.
        </p>

        {errorMsg && (
          <div className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-sm">
            {errorMsg}
          </div>
        )}

        <form className="mt-6 flex flex-col gap-4" onSubmit={handle}>
          <div className="relative">
            <Mail className="absolute left-3 top-3 text-gray-400" size={20} />
            <input
              type="email"
              name="email"
              placeholder="Email"
              value={formData.email}
              onChange={(e) =>
                setFormData({ ...formData, email: e.target.value })
              }
              className="w-full bg-gray-800 rounded-lg py-3 pl-10 pr-4 text-white border border-gray-700 focus:ring-2 focus:ring-purple-500 focus:outline-none"
              required
            />
          </div>

          <div className="relative">
            <Lock className="absolute left-3 top-3 text-gray-400" size={20} />
            <input
              type={showPassword ? "text" : "password"}
              name="password"
              placeholder="Password"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              className="w-full bg-gray-800 rounded-lg py-3 pl-10 pr-10 text-white border border-gray-700 focus:ring-2 focus:ring-purple-500 focus:outline-none"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-3 text-gray-400 hover:text-gray-200"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full bg-purple-600 hover:bg-purple-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors py-3 rounded-lg text-white font-semibold text-lg shadow-md"
          >
            {isSubmitting ? "Logging in..." : "Login"}
          </button>
        </form>

        <p className="text-gray-400 text-center mt-4">
          Don't have an account?{" "}
          <Link to="/signup" className="text-purple-400 hover:underline">
            Sign Up
          </Link>
        </p>
      </div>
    </div>
  );
};

export default Login;

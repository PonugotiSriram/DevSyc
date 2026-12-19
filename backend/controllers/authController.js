import { hash, compare } from 'bcryptjs';

import pkg from "jsonwebtoken";
const { sign } = pkg;
import User from "../models/User.js";
import { nanoid } from "nanoid";
export async function signup(req, res) {
  const { username, email, password, role } = req.body;
  const normalizedEmail = email.trim().toLowerCase();
  try {
    // Check if the email is already taken (case-insensitive)
    const existingUser = await User.findOne({
      email: { $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
    });
    if (existingUser) {
      return res.status(400).json({ message: "Email already exists" });
    }
    // Hash the password
    const hashedPassword = await hash(password, 10);

    // Create new user
    const userId = nanoid(7);
    const newUser = new User({
      username: username.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: role || "user",
      uid: userId,
    });

    await newUser.save();

    res.status(200).json({ message: "User registered successfully" });
  } catch (error) {
    res.status(500).json({ message: "Error registering user", error: error.message });
  }
}

export async function login(req, res) {
  const { email, password } = req.body;
  const normalizedEmail = email.trim().toLowerCase();
  try {
    const user = await User.findOne({
      email: { $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
    });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isMatch = await compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ message: "Server JWT configuration error" });
    }

    const token = sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    return res.status(200).json({
      token,
      userId: user._id,
      message: "User logged in",
      id: user.uid,
      role: user.role,
      username: user.username,
      email: user.email,
    });
  } catch (error) {
    return res.status(500).json({ message: "Error logging in", error: error.message });
  }
}

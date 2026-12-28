import { nanoid } from "nanoid";
import axios from "axios";
import { users, rooms } from "../sharedState/sharedState.js";
import nodemailer from "nodemailer";
import RoomHistory from "../models/RoomHistory.js";
import chatHistory from "../models/chatRoom.js";

export async function joinRoom(req, res) {
  const { userId } = req.body;
  const { roomCode } = req.body;
  if (rooms[roomCode] == null)
    return res.status(404).json({ message: "Room not found", success: false });
  rooms[roomCode].push(userId);
  users[userId] = roomCode;

  const roomHistory = await RoomHistory.findOne({ roomCode: roomCode });
  if(!roomHistory) {
    return res.json({
      message: "Room history not found", 
      success: false 
    });
  }
  roomHistory.events.push({
    userId: userId,
    action: "join",
    time: Date.now(),
  });
  await roomHistory.save();

  await chatHistory.updateOne(
    { roomId: roomCode },
    { $addToSet: { users: userId } }
  );
  res
    .status(200)
    .json({ message: `User Joined ${userId} - ${userId} `, success: true });
}

export async function createRoom(req, res) {
  const { userId } = req.body;
  //room create DB
  try {
    const roomCode = nanoid(8);
    rooms[roomCode] = [];
    rooms[roomCode].push(userId);
    users[userId] = roomCode;
    await RoomHistory.create({
      roomCode: roomCode,
      events: [
        {
          userId: userId,
          action: "join",
          time: Date.now(),
        },
      ],
    });
    await chatHistory.create({
      roomId: roomCode,
      users: [userId],
      messages: [],
    });
    console.log("Done");
    return res
      .status(200)
      .json({ message: `Room created `, roomCode, success: true });
  } catch (err) {
    return res.status(500).json({ message: "Error", success: false });
  }
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const sanitizeHeaderText = (value) =>
  String(value).replace(/[\r\n]+/g, " ").trim();

const parseSenderAddress = (raw) => {
  const trimmed = String(raw || "").trim();
  const match = trimmed.match(/^(.*?)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^"|"$/g, "") || "DevSync",
      email: match[2].trim(),
    };
  }
  return { name: "DevSync", email: trimmed };
};

const createEmailTransporter = () => {
  const emailUser = (process.env.EMAIL_USER || "").trim();
  const emailPass = (process.env.EMAIL_PASS || "").trim();
  const emailHost = (process.env.EMAIL_HOST || "").trim();
  const emailPort = Number(process.env.EMAIL_PORT) || 587;
  const emailSecure =
    process.env.EMAIL_SECURE !== undefined
      ? process.env.EMAIL_SECURE === "true"
      : emailPort === 465;

  const baseConfig = {
    auth: {
      user: emailUser,
      pass: emailPass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };

  if (emailHost) {
    return nodemailer.createTransport({
      ...baseConfig,
      host: emailHost,
      port: emailPort,
      secure: emailSecure,
    });
  }

  return nodemailer.createTransport({
    ...baseConfig,
    service: (process.env.EMAIL_SERVICE || "gmail").trim(),
  });
};

export const sendCode = async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const recipient = String(body.to || body.email || "").trim();
  const roomCode = typeof body.roomCode === "string" ? body.roomCode.trim() : "";
  const code = typeof body.code === "string" ? body.code : "";
  const language = typeof body.language === "string" ? body.language.trim() : "";
  const hasCodeSnippet = code.trim().length > 0;

  if (!recipient || !EMAIL_REGEX.test(recipient)) {
    return res.status(400).json({
      success: false,
      message: "A valid recipient email address ('to' or 'email') is required.",
    });
  }

  if (hasCodeSnippet && !language) {
    return res.status(400).json({
      success: false,
      message: "The 'language' field is required when sharing a code snippet.",
    });
  }

  if (!hasCodeSnippet && !roomCode) {
    return res.status(400).json({
      success: false,
      message:
        "Provide either 'roomCode' or both 'code' and 'language' to send an email.",
    });
  }

  const brevoApiKey = (process.env.BREVO_API_KEY || "").trim();
  const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
  const emailUser = (process.env.EMAIL_USER || "").trim();
  const emailPass = (process.env.EMAIL_PASS || "").trim();
  const configuredFrom = (process.env.EMAIL_FROM || emailUser).trim();

  if (brevoApiKey) {
    const sender = parseSenderAddress(configuredFrom);
    if (!sender.email) {
      return res.status(500).json({
        success: false,
        message:
          "Email service is not configured on the server. Missing EMAIL_FROM (or EMAIL_USER) for Brevo.",
      });
    }
  } else if (resendApiKey) {
    if (!configuredFrom) {
      return res.status(500).json({
        success: false,
        message:
          "Email service is not configured on the server. Missing EMAIL_FROM (or EMAIL_USER) for Resend.",
      });
    }
  } else if (!emailUser || !emailPass) {
    return res.status(500).json({
      success: false,
      message:
        "Email service is not configured on the server. Set BREVO_API_KEY, RESEND_API_KEY, or both EMAIL_USER and EMAIL_PASS environment variables.",
    });
  }

  const customSubject =
    typeof body.subject === "string" ? sanitizeHeaderText(body.subject) : "";
  const subject =
    customSubject ||
    (hasCodeSnippet
      ? roomCode
        ? `Shared ${sanitizeHeaderText(language)} code from DevSync (Room: ${sanitizeHeaderText(roomCode)})`
        : `Shared ${sanitizeHeaderText(language)} code from DevSync`
      : "Your Room Code for DevSync");

  const textParts = ["Welcome to DevSync!"];
  if (roomCode) {
    textParts.push("", `Room Code: ${roomCode}`);
  }
  if (hasCodeSnippet) {
    textParts.push(
      "",
      `Language: ${language}`,
      "",
      "Shared Code:",
      "----------------------------------------",
      code,
      "----------------------------------------"
    );
  } else {
    textParts.push(
      "",
      "Use this code to join the room and start collaborating with your team."
    );
  }
  textParts.push("", "Happy coding!");
  const textBody = textParts.join("\n");

  const roomCodeHtml = roomCode
    ? `
        <p style="margin: 0 0 12px; color: #374151;">Here is your room code to join the collaborative coding session:</p>
        <div style="background-color: #1F2937; padding: 14px 16px; border-radius: 8px; margin: 16px 0;">
          <strong style="color: #FFFFFF; font-size: 16px; letter-spacing: 0.5px;">Room Code: ${escapeHtml(roomCode)}</strong>
        </div>
      `
    : "";

  const codeSnippetHtml = hasCodeSnippet
    ? `
        <p style="margin: 16px 0 8px; color: #374151;"><strong>Language:</strong> ${escapeHtml(language)}</p>
        <pre style="margin: 0 0 16px; padding: 16px; background-color: #0F172A; color: #E2E8F0; border-radius: 8px; overflow-x: auto; font-family: 'Fira Code', Consolas, Monaco, 'Courier New', monospace; font-size: 13px; line-height: 1.5; white-space: pre;"><code>${escapeHtml(code)}</code></pre>
      `
    : "";

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto; color: #111827; line-height: 1.5;">
      <h2 style="color: #4F46E5; margin-bottom: 12px;">Welcome to DevSync!</h2>
      ${roomCodeHtml}
      ${codeSnippetHtml}
      <p style="margin: 16px 0 0; color: #4B5563;">Happy coding!</p>
    </div>
  `;

  try {
    if (brevoApiKey) {
      const sender = parseSenderAddress(configuredFrom);
      await axios.post(
        "https://api.brevo.com/v3/smtp/email",
        {
          sender: { name: sender.name, email: sender.email },
          to: [{ email: recipient }],
          subject,
          textContent: textBody,
          htmlContent: htmlBody,
        },
        {
          headers: {
            "api-key": brevoApiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          timeout: 15000,
        }
      );
    } else if (resendApiKey) {
      await axios.post(
        "https://api.resend.com/emails",
        {
          from: configuredFrom,
          to: [recipient],
          subject,
          text: textBody,
          html: htmlBody,
        },
        {
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          timeout: 15000,
        }
      );
    } else {
      const transporter = createEmailTransporter();
      await transporter.sendMail({
        from: configuredFrom,
        to: recipient,
        subject,
        text: textBody,
        html: htmlBody,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Email sent successfully",
    });
  } catch (error) {
    const providerError =
      error.response?.data?.message ||
      error.response?.data?.error ||
      error.code ||
      error.message;
    console.error("Error sending email:", error.response?.data || error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to send email. Please try again later.",
      error: providerError,
    });
  }
};

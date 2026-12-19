import express from "express";
import axios from "axios";

const router = express.Router();

const PISTON_EXECUTE_URL = "https://api.onlinecompiler.io/api/v2/piston/execute";

function resolveRuntimeAndFile(lang, code) {
  if (lang === "python" || lang === "py") {
    return {
      runtime: "python",
      fileName: "main.py",
      content: code,
    };
  }

  if (lang === "javascript" || lang === "js") {
    return {
      runtime: "javascript",
      fileName: "main.js",
      content: code,
    };
  }

  if (lang === "cpp" || lang === "c++") {
    return {
      runtime: "c++",
      fileName: "main.cpp",
      content: code,
    };
  }

  if (lang === "c") {
    return {
      runtime: "c",
      fileName: "main.c",
      content: code,
    };
  }

  // Default: Java
  const classMatch = code.match(/public\s+class\s+([A-Za-z0-9_]+)/);
  const className = classMatch ? classMatch[1] : "Main";
  const content = code.includes("class ")
    ? code
    : `public class ${className} {\n  public static void main(String[] args) {\n    ${code}\n  }\n}`;

  return {
    runtime: "java",
    fileName: `${className}.java`,
    content,
  };
}

function normalizeResponse(data) {
  const compile = data?.compile;
  const run = data?.run;

  const compileOutput = (compile?.stderr || compile?.output || compile?.stdout || "").trim();
  const runOutput = (
    run?.output ||
    [run?.stdout, run?.stderr].filter(Boolean).join("\n")
  ).trim();

  const combined = [compileOutput, runOutput].filter(Boolean).join("\n").trim();

  const compileFailed = typeof compile?.code === "number" && compile.code !== 0;
  const code = compileFailed
    ? compile.code
    : typeof run?.code === "number"
      ? run.code
      : 0;

  return {
    run: {
      output: combined || (code === 0 ? "Program completed successfully." : "Execution failed with no output."),
      code,
    },
  };
}

router.post("/", async (req, res) => {
  const apiKey = process.env.COMPILER_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      run: {
        output: "COMPILER_API_KEY is not configured.",
        code: 1,
      },
    });
  }

  const { language, sourceCode, files, stdin } = req.body;
  const code = (files && files[0] && files[0].content) || sourceCode || "";
  const lang = (language || "java").toLowerCase().trim();

  if (!code.trim()) {
    return res.json({ run: { output: "Error: No source code provided.", code: 1 } });
  }

  const { runtime, fileName, content } = resolveRuntimeAndFile(lang, code);

  const payload = {
    language: runtime,
    version: "*",
    files: [{ name: fileName, content }],
  };
  if (typeof stdin === "string" && stdin.length > 0) {
    payload.stdin = stdin;
  }

  try {
    const response = await axios.post(PISTON_EXECUTE_URL, payload, {
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
      },
      timeout: 15000,
    });

    return res.json(normalizeResponse(response.data));
  } catch (error) {
    if (error.code === "ECONNABORTED") {
      return res.status(504).json({
        run: {
          output: "Time Limit Exceeded (15s)",
          code: 1,
        },
      });
    }

    const message =
      error.response?.data?.message ||
      error.response?.data?.run?.output ||
      error.response?.data?.detail ||
      error.message ||
      "Execution request failed.";

    return res.status(error.response?.status || 502).json({
      run: {
        output: String(message).trim(),
        code: 1,
      },
    });
  }
});

export default router;

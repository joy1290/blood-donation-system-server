import app, { serverReady } from "../server.js";

export default async function handler(req, res) {
  try {
    await serverReady;
    return app(req, res);
  } catch (error) {
    console.error("Vercel Handler Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server initialization failed.",
    });
  }
}
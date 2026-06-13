import crypto from "crypto";

const ALLOWED_EMAIL = "vijaymanasuriya1@gmail.com";
const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const otpStore = new Map(); // email -> { otp, expires, attempts }

export function generateOTP() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function handleSendOtp({ email }, res, jsonResponse) {
  if (!email || typeof email !== "string") {
    return jsonResponse(res, 400, { error: "Email address is required." });
  }

  const normalized = email.trim().toLowerCase();

  if (normalized !== ALLOWED_EMAIL.toLowerCase()) {
    return jsonResponse(res, 403, {
      error: "This email is not authorized for Admin Panel access. Only vijaymanasuriya1@gmail.com is allowed.",
    });
  }

  const otp = generateOTP();
  const expires = Date.now() + OTP_EXPIRY_MS;
  otpStore.set(normalized, { otp, expires, attempts: 0 });

  console.log(`\n🔐 [DEMO MODE] Admin OTP for ${email}: ${otp} (valid 5 min)\n`);

  return jsonResponse(res, 200, {
    success: true,
    demo: true,
    demoOtp: otp,
    message: "OTP sent (demo mode — see server console and the OTP box below).",
    expiresInMinutes: 5,
  });
}

export async function handleVerifyOtp({ email, otp }, res, jsonResponse) {
  if (!email || !otp) {
    return jsonResponse(res, 400, { error: "Email and OTP are required." });
  }

  const normalized = email.trim().toLowerCase();

  if (normalized !== ALLOWED_EMAIL.toLowerCase()) {
    return jsonResponse(res, 403, { error: "Email not authorized." });
  }

  const record = otpStore.get(normalized);

  if (!record) {
    return jsonResponse(res, 400, {
      error: "No OTP found for this email. Please request a new OTP.",
    });
  }

  if (Date.now() > record.expires) {
    otpStore.delete(normalized);
    return jsonResponse(res, 400, {
      error: "OTP has expired. Please request a new one.",
    });
  }

  record.attempts = (record.attempts || 0) + 1;
  if (record.attempts > 5) {
    otpStore.delete(normalized);
    return jsonResponse(res, 429, {
      error: "Too many failed attempts. Please request a new OTP.",
    });
  }

  if (String(otp).trim() !== record.otp) {
    return jsonResponse(res, 400, {
      error: `Invalid OTP. ${5 - record.attempts} attempts remaining.`,
    });
  }

  otpStore.delete(normalized);

  const token = crypto.randomBytes(32).toString("hex");

  const user = {
    id: 1,
    name: "Administrator",
    email: ALLOWED_EMAIL,
    mobile: ALLOWED_EMAIL,
    role: "admin",
    isActive: true,
  };

  console.log(`✅ Admin ${email} authenticated successfully via Email OTP`);

  return jsonResponse(res, 200, {
    success: true,
    token,
    user,
  });
}

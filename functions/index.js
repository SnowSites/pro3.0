import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { v2 as cloudinary } from "cloudinary";
import crypto from "node:crypto";

const CLOUDINARY_CLOUD_NAME = defineSecret("CLOUDINARY_CLOUD_NAME");
const CLOUDINARY_API_KEY = defineSecret("CLOUDINARY_API_KEY");
const CLOUDINARY_API_SECRET = defineSecret("CLOUDINARY_API_SECRET");

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/svg+xml"
]);

const MAX_BYTES = 10 * 1024 * 1024;

const json = (res, status, payload) => {
  res.status(status);
  res.set("Content-Type", "application/json; charset=utf-8");
  res.send(JSON.stringify(payload));
};

const toError = (code, message, details = null) => ({ ok: false, code, message, details });

const isLikelyImageUrl = (value) => {
  try {
    const url = new URL(String(value || "").trim());
    return ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
};

const fetchImage = async (remoteUrl) => {
  const response = await fetch(remoteUrl, {
    redirect: "follow",
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; ImageMirrorBot/1.0; +https://firebase.google.com/docs/functions)"
    }
  });

  if (!response.ok) {
    throw Object.assign(new Error(`Falha ao baixar imagem: HTTP ${response.status}`), { exposeCode: "download_failed" });
  }

  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_MIME.has(contentType)) {
    throw Object.assign(new Error(`Tipo de arquivo não suportado: ${contentType || 'desconhecido'}`), { exposeCode: "invalid_content_type" });
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (!buffer.length) {
    throw Object.assign(new Error("A imagem está vazia."), { exposeCode: "empty_image" });
  }
  if (buffer.length > MAX_BYTES) {
    throw Object.assign(new Error("A imagem excede o limite de 10 MB."), { exposeCode: "image_too_large" });
  }

  return { buffer, contentType };
};

const uploadToCloudinary = async ({ buffer, contentType, sourceUrl, folder = "site_uploads" }) => {
  const hash = crypto.createHash("sha1").update(sourceUrl).digest("hex").slice(0, 20);
  return await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      folder,
      public_id: `img_${hash}_${Date.now()}`,
      resource_type: "image",
      overwrite: false,
      invalidate: false,
      unique_filename: true,
      use_filename: false
    }, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
    stream.end(buffer);
  });
};

export const mirrorImageToCloudinary = onRequest({
  region: "southamerica-east1",
  cors: true,
  secrets: [CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET],
  timeoutSeconds: 60,
  memory: "512MiB"
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, toError("method_not_allowed", "Use POST."));

  const imageUrl = String(req.body?.imageUrl || "").trim();
  const folder = String(req.body?.folder || "site_uploads").trim().replace(/[^a-zA-Z0-9/_-]+/g, "_");
  if (!imageUrl || !isLikelyImageUrl(imageUrl)) {
    return json(res, 400, toError("invalid_url", "URL inválida ou ausente."));
  }

  try {
    cloudinary.config({
      cloud_name: CLOUDINARY_CLOUD_NAME.value(),
      api_key: CLOUDINARY_API_KEY.value(),
      api_secret: CLOUDINARY_API_SECRET.value(),
      secure: true
    });

    const { buffer, contentType } = await fetchImage(imageUrl);
    const result = await uploadToCloudinary({ buffer, contentType, sourceUrl: imageUrl, folder });
    return json(res, 200, {
      ok: true,
      secure_url: result?.secure_url || null,
      public_id: result?.public_id || null,
      bytes: result?.bytes || buffer.length,
      format: result?.format || null,
      original_url: imageUrl
    });
  } catch (error) {
    const message = error?.message || "Erro ao transformar imagem no Cloudinary.";
    const code = error?.exposeCode || "cloudinary_upload_failed";
    return json(res, 400, toError(code, message));
  }
});

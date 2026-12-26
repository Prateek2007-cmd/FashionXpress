import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { requireAuth } from "../middlewares/auth.js";
import { uploadToCloudinary } from "../lib/cloudinary.js";

const router: IRouter = Router();

// Store file in memory, then stream to Cloudinary when configured.
// When Cloudinary env vars are missing (or Cloudinary rejects the upload),
// images fall back to an inline data URL so merchant/admin product photos
// still save and display instead of failing with "not configured". The
// frontend compresses photos to ~1000px JPEG first, so inline images stay
// small; anything still large is rejected with a clear message.
const storage = multer.memoryStorage();

const MAX_INLINE_BYTES = 2_500_000; // ~2.5 MB raw (~3.3 MB base64 in DB)

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max (supports HD videos)
  fileFilter: (_req, file, cb) => {
    const allowed = [
      "image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif",
      "image/avif", "image/heic", "image/heif",
      "video/mp4", "video/mov", "video/avi", "video/webm", "video/quicktime",
    ];
    if (!allowed.includes(file.mimetype)) {
      cb(new Error("Only image or video files are allowed (JPG, PNG, WebP)"));
      return;
    }
    cb(null, true);
  },
});

// Multer errors (bad type, file too large) must come back as JSON, not
// Express's default HTML error page, so the UI can show the real reason.
function handleUpload(mw: any) {
  return (req: Request, res: Response, next: NextFunction) => {
    mw(req, res, (err: any) => {
      if (err) {
        const msg = err.code === "LIMIT_FILE_SIZE"
          ? "File is too large. Please use a photo under 50 MB."
          : err.message || "Upload failed";
        res.status(400).json({ error: msg });
        return;
      }
      next();
    });
  };
}

function cloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET,
  );
}

async function storeFile(file: Express.Multer.File, folder: string) {
  if (cloudinaryConfigured()) {
    try {
      const result = await uploadToCloudinary(file.buffer, file.mimetype, folder);
      return { ...result, storage: "cloudinary" as const };
    } catch (err: any) {
      console.error("Cloudinary upload failed, falling back to inline:", err?.message);
      // fall through to inline for images
    }
  }
  if (!file.mimetype.startsWith("image/")) {
    throw new Error("Video upload needs Cloudinary configured on the server. Please upload a photo instead.");
  }
  if (file.buffer.length > MAX_INLINE_BYTES) {
    throw new Error("Photo is too large after compression. Please use a smaller photo (under 2.5 MB) or configure Cloudinary on the server.");
  }
  const mime = file.mimetype === "image/jpg" ? "image/jpeg" : file.mimetype;
  return {
    url: `data:${mime};base64,${file.buffer.toString("base64")}`,
    publicId: "",
    resourceType: "image" as const,
    format: mime.split("/")[1] || "jpeg",
    bytes: file.buffer.length,
    width: undefined,
    height: undefined,
    storage: "inline" as const,
  };
}

/**
 * POST /api/upload
 * Accepts: multipart/form-data with field "file" (image or video)
 * Optional query: ?folder=custom-folder-name
 * Returns: { url, publicId, resourceType, format, bytes, width?, height?, storage }
 */
router.post(
  "/upload",
  requireAuth("admin", "merchant"),
  handleUpload(upload.single("file")),
  async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }
    try {
      const folder = (req.query.folder as string) || "fashion-xpress/products";
      const result = await storeFile(req.file, folder);
      res.json(result);
    } catch (err: any) {
      console.error("Upload error:", err.message);
      res.status(400).json({ error: err.message || "Upload failed. Please try again." });
    }
  }
);

/**
 * POST /api/upload/multiple
 * Accepts up to 10 files at once (images or videos)
 * Returns: { files: [{ url, publicId, ... }] }
 */
router.post(
  "/upload/multiple",
  requireAuth("admin", "merchant"),
  handleUpload(upload.array("files", 10)),
  async (req: Request, res: Response): Promise<void> => {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: "No files uploaded" });
      return;
    }
    try {
      const folder = (req.query.folder as string) || "fashion-xpress/products";
      const results = await Promise.all(files.map((f) => storeFile(f, folder)));
      res.json({ files: results });
    } catch (err: any) {
      console.error("Multi-upload error:", err.message);
      res.status(400).json({ error: err.message || "One or more uploads failed. Please try again." });
    }
  }
);

export default router;

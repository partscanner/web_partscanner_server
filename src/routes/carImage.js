// src/routes/carImage.js
import express from "express";
const router = express.Router();

// // Node 18+ ya trae fetch global
// const {
//   RAPIDAPI_KEY,
//   CARS_RAPIDAPI_HOST = "cars-database-with-image.p.rapidapi.com",
//   CARS_RAPIDAPI_BASE_URL = "https://cars-database-with-image.p.rapidapi.com",
// } = process.env;

// function requireKey(res) {
//   if (!RAPIDAPI_KEY) {
//     console.error("[CARS] RAPIDAPI_KEY missing in backend");
//     res.status(500).json({ error: "RAPIDAPI_KEY missing in backend" });
//     return false;
//   }
//   return true;
// }

// // Helper: toma el primer URL de imagen creíble que encuentre en un objeto
// function extractImageUrl(obj) {
//   if (!obj || typeof obj !== "object") return null;
//   const candidates = [
//     obj.image,
//     obj.image_url,
//     obj.imageUrl,
//     obj.thumbnail,
//     obj.thumbnail_url,
//     obj.photo,
//   ].filter(Boolean);

//   if (Array.isArray(obj.images) && obj.images.length) candidates.push(obj.images[0]);
//   if (Array.isArray(obj.pictures) && obj.pictures.length) candidates.push(obj.pictures[0]);

//   const pick = candidates.find((u) => typeof u === "string" && /^https?:\/\//.test(u));
//   return pick || null;
// }

// // GET /api/car-image?make=Hyundai&model=i20&year=2013
// router.get("/", async (req, res) => {
//   if (!requireKey(res)) return;

//   const make = String(req.query.make || "").trim();
//   const model = String(req.query.model || "").trim();
//   const year = String(req.query.year || "").trim();

//   if (!make && !model && !year) {
//     return res.status(400).json({ error: "Missing make/model/year" });
//   }

//   try {
//     // 1) Simple Search (más preciso cuando tenemos make/model/year)
//     const q1 = [make, model, year].filter(Boolean).join(" ");
//     const url1 = `${CARS_RAPIDAPI_BASE_URL}/api/search/simple?q=${encodeURIComponent(q1)}`;
//     const r1 = await fetch(url1, {
//       headers: {
//         "x-rapidapi-key": CARS_RAPIDAPI_KEY,
//         "x-rapidapi-host": CARS_RAPIDAPI_HOST,
//         accept: "application/json",
//       },
//     });

//     let imgUrl = null;
//     let raw = null;

//     if (r1.ok) {
//       const data1 = await r1.json().catch(() => ({}));
//       raw = data1;

//       // La API suele devolver arrays tipo `results`, `data`, etc.
//       const items =
//         data1?.results ??
//         data1?.data ??
//         data1?.cars ??
//         data1?.items ??
//         (Array.isArray(data1) ? data1 : []);

//       if (Array.isArray(items) && items.length) {
//         for (const it of items) {
//           imgUrl = extractImageUrl(it) || extractImageUrl(it?.car) || extractImageUrl(it?.variant);
//           if (imgUrl) break;
//         }
//       }
//     }

//     // 2) Fallback: búsqueda libre si no encontramos nada en el paso 1
//     if (!imgUrl) {
//       const q2 = [make, model, year].filter(Boolean).join(" ");
//       const url2 = `${CARS_RAPIDAPI_BASE_URL}/api/search/advanced?q=${encodeURIComponent(q2)}`;
//       const r2 = await fetch(url2, {
//         headers: {
//           "x-rapidapi-key": CARS_RAPIDAPI_KEY,
//           "x-rapidapi-host": CARS_RAPIDAPI_HOST,
//           accept: "application/json",
//         },
//       });

//       if (r2.ok) {
//         const data2 = await r2.json().catch(() => ({}));
//         raw = raw ?? data2;

//         const items =
//           data2?.results ??
//           data2?.data ??
//           data2?.cars ??
//           data2?.items ??
//           (Array.isArray(data2) ? data2 : []);

//         if (Array.isArray(items) && items.length) {
//           for (const it of items) {
//             imgUrl = extractImageUrl(it) || extractImageUrl(it?.car) || extractImageUrl(it?.variant);
//             if (imgUrl) break;
//           }
//         }
//       }
//     }

//     if (!imgUrl) {
//       return res.status(404).json({
//         status: "NOT_FOUND",
//         message: "No image found for the given vehicle",
//         sample: raw ? (Array.isArray(raw) ? raw.slice(0, 3) : raw) : undefined,
//       });
//     }

//     return res.json({
//       status: "OK",
//       make,
//       model,
//       year,
//       image: imgUrl,
//     });
//   } catch (err) {
//     console.error("[CARS][IMAGE] error:", err);
//     res.status(500).json({ error: "Failed to fetch car image" });
//   }
// });

export default router;

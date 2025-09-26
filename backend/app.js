import express from "express";
import http from "http";
import { Server } from "socket.io";
import pool from "./db.js";
import bodyParser from "body-parser";
import cors from "cors";

const app = express();
app.use(bodyParser.json());
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

// WebSocket
io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);
});

// API ambil antrian
app.post("/ambil", async (req, res) => {
  const { jenis } = req.body;
  const [rows] = await pool.query(
    "SELECT MAX(no_antrian) as max FROM antrian WHERE jenis=?",
    [jenis]
  );
  const next = (rows[0].max || 0) + 1;
  const [insert] = await pool.query(
    "INSERT INTO antrian(no_antrian, jenis, status) VALUES(?, ?, 'menunggu')",
    [next, jenis]
  );

  const newAntrian = {
    id: insert.insertId,
    no_antrian: next,
    jenis,
    status: "menunggu",
    loket: null,
  };

  io.emit("antrianBaru", newAntrian); // 🔔 broadcast
  res.json({ nomor: next });
});


// GET semua antrian berdasarkan jenis
app.get("/antrian/:jenis", async (req, res) => {
  const { jenis } = req.params;
  const [rows] = await pool.query("SELECT * FROM antrian WHERE jenis=? ORDER BY id ASC", [jenis]);
  res.json(rows);
});

// API panggil ulang
// API panggil ulang
app.post("/panggilUlang", async (req, res) => {
  const { id, loket } = req.body;
  const [rows] = await pool.query("SELECT * FROM antrian WHERE id=?", [id]);
  if (rows.length === 0) return res.json({ message: "Antrian tidak ditemukan" });

  const antrian = rows[0];

  // ✅ update status agar konsisten
  await pool.query(
    "UPDATE antrian SET status='dipanggil', loket=? WHERE id=?",
    [loket, id]
  );

  const updated = { ...antrian, status: "dipanggil", loket };

  // ✅ broadcast ke semua display
  io.emit("panggil", {
    id: updated.id,
    no: updated.no_antrian,
    jenis: updated.jenis,
    loket: updated.loket,
  });

  res.json({ success: true, antrian: updated });
});


// API selesai
app.post("/selesai", async (req, res) => {
  const { id } = req.body;
  await pool.query("UPDATE antrian SET status='selesai' WHERE id=?", [id]);
  io.emit("selesai", { id });
  res.json({ success: true });
});

// API hapus
app.delete("/hapus/:id", async (req, res) => {
  const { id } = req.params;

  // ambil data sebelum delete untuk tahu jenis
  const [rows] = await pool.query("SELECT * FROM antrian WHERE id=?", [id]);
  if (rows.length === 0) return res.json({ success: false, message: "Data tidak ditemukan" });

  const deleted = rows[0];

  await pool.query("DELETE FROM antrian WHERE id=?", [id]);

  // broadcast lengkap termasuk jenis
  io.emit("hapus", { id, jenis: deleted.jenis });

  res.json({ success: true });
});



app.post("/panggil", async (req, res) => {
  const { loket, jenis } = req.body;

  // cari antrian berikutnya berdasarkan jenis
  const [rows] = await pool.query(
    "SELECT * FROM antrian WHERE jenis=? AND status='menunggu' ORDER BY no_antrian ASC LIMIT 1",
    [jenis]
  );

  if (rows.length === 0) {
    return res.json({ message: "Tidak ada antrian menunggu" });
  }

  const next = rows[0];

  // update status ke dipanggil
  await pool.query(
    "UPDATE antrian SET status='dipanggil', loket=? WHERE id=?",
    [loket, next.id]
  );

  const updated = { ...next, status: "dipanggil", loket };

  // broadcast ke semua display
  io.emit("panggil", {
    id: updated.id,
    no: updated.no_antrian,
    jenis: updated.jenis,
    loket: updated.loket,
  });

  res.json({ antrian: updated });
});



// Jalankan server
server.listen(5000, () => console.log("Backend running at http://localhost:5000"));

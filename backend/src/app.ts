import express from "express";
import cors from "cors";
import { eventsRouter } from "./routes/events";
import { bookingsRouter } from "./routes/bookings";
import { errorHandler } from "./middleware/errorHandler";

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/events", eventsRouter);
  app.use("/bookings", bookingsRouter);

  app.use(errorHandler);
  return app;
}

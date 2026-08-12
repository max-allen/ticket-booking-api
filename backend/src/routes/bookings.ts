import { Router } from "express";
import { z } from "zod";
import { createBooking, getBooking } from "../services/booking";
import { HttpError } from "../lib/httpError";

export const bookingsRouter = Router();

const createBookingSchema = z.object({
  eventId: z.string().uuid(),
  items: z
    .array(
      z.object({
        tierId: z.string().uuid(),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1),
  idempotencyKey: z.string().min(8),
  userId: z.string().optional(),
});

bookingsRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, parsed.error.issues.map((i) => i.message).join("; "));
    }

    const booking = await createBooking(parsed.data);
    const status = booking.status === "confirmed" ? 201 : 402; // simulated payment declined
    res.status(status).json(booking);
  } catch (err) {
    next(err);
  }
});

bookingsRouter.get("/:id", async (req, res, next) => {
  try {
    res.json(await getBooking(req.params.id));
  } catch (err) {
    next(err);
  }
});

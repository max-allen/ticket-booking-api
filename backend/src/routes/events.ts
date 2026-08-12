import { Router } from "express";
import { getEventDetail, listEvents } from "../services/events";

export const eventsRouter = Router();

eventsRouter.get("/", async (_req, res, next) => {
  try {
    res.json(await listEvents());
  } catch (err) {
    next(err);
  }
});

eventsRouter.get("/:id", async (req, res, next) => {
  try {
    res.json(await getEventDetail(req.params.id));
  } catch (err) {
    next(err);
  }
});

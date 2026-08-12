import { useQuery } from "@tanstack/react-query";
import { fetchEvents } from "../api/client";

interface Props {
  onSelect: (eventId: string) => void;
}

export function EventList({ onSelect }: Props) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["events"],
    queryFn: fetchEvents,
  });

  if (isLoading) return <p className="status-text">Loading events…</p>;
  if (isError) {
    return <p className="status-text status-text--error">Couldn't load events: {(error as Error).message}</p>;
  }
  if (!data || data.length === 0) {
    return <p className="status-text">No events on sale right now.</p>;
  }

  return (
    <div className="event-grid">
      {data.map((event) => (
        <button key={event.id} className="event-card" onClick={() => onSelect(event.id)}>
          <span className="event-card__name">{event.name}</span>
          <span className="event-card__meta">{event.venue}</span>
          <span className="event-card__meta">
            {new Date(event.eventDate).toLocaleString("en-US", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        </button>
      ))}
    </div>
  );
}

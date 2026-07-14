export function isWithinMessagingHours(
  timezone: string,
  startHour: number,
  endHour: number,
): boolean {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    });
    const currentHour = parseInt(formatter.format(new Date()), 10);
    return currentHour >= startHour && currentHour < endHour;
  } catch {
    return true;
  }
}

export function getNextMessagingWindowStart(
  timezone: string,
  startHour: number,
): Date {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find((p) => p.type === "year")?.value ?? "2025", 10);
    const month = parseInt(parts.find((p) => p.type === "month")?.value ?? "1", 10);
    const day = parseInt(parts.find((p) => p.type === "day")?.value ?? "1", 10);
    const hour = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);

    let targetDate: Date;
    if (hour < startHour) {
      targetDate = new Date(
        new Date(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(startHour).padStart(2, "0")}:01:00`).toLocaleString("en-US", { timeZone: timezone }),
      );
    } else {
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const tParts = formatter.formatToParts(tomorrow);
      const tYear = parseInt(tParts.find((p) => p.type === "year")?.value ?? "2025", 10);
      const tMonth = parseInt(tParts.find((p) => p.type === "month")?.value ?? "1", 10);
      const tDay = parseInt(tParts.find((p) => p.type === "day")?.value ?? "1", 10);
      targetDate = new Date(
        new Date(`${tYear}-${String(tMonth).padStart(2, "0")}-${String(tDay).padStart(2, "0")}T${String(startHour).padStart(2, "0")}:01:00`).toLocaleString("en-US", { timeZone: timezone }),
      );
    }

    const diff = targetDate.getTime() - now.getTime();
    if (diff <= 0) {
      return new Date(now.getTime() + 60 * 1000);
    }
    return new Date(now.getTime() + diff);
  } catch {
    return new Date(Date.now() + 8 * 60 * 60 * 1000);
  }
}

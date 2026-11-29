export function localIsoDate(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

export function initialDepartureDate(): string {
	const date = new Date();
	date.setDate(date.getDate() + 14);
	return localIsoDate(date);
}

export function dateFromIso(value: string): Date {
	const [year, month, day] = value.split("-").map(Number);
	return new Date(year, month - 1, day, 12, 0, 0);
}

export function formatDepartureDate(value: string): string {
	return new Intl.DateTimeFormat("en-US", {
		weekday: "short",
		month: "short",
		day: "numeric",
		year: "numeric",
	}).format(dateFromIso(value));
}

export function formatFlightTime(value: string): string {
	const date = new Date(value);
	return new Intl.DateTimeFormat("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	}).format(date);
}

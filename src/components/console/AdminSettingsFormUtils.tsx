export const adminFieldClass =
  "mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
export const adminActionClass =
  "rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50";
export const planSlugs = ["spark", "director", "studio"] as const;

export function readAdminEnum<Values extends readonly string[]>(
  values: Values,
  candidate: string,
  label: string,
): Values[number] {
  const match = values.find((value) => value === candidate);
  if (!match) throw new Error("Invalid " + label);
  return match;
}

export function readFormValue(f: FormData, key: string): string {
  const entry = f.get(key);
  return typeof entry === "string" ? entry.trim() : "";
}

export function parseUsdToCents(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw new Error("Enter a dollar amount with up to two decimal places");
  return Math.round(Number(s) * 100);
}

export function AdminTextField({
  name,
  label,
  initial,
  type = "text",
  required = true,
}: {
  name: string;
  label: string;
  initial: string | number;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="block text-xs">
      {label}
      <input
        name={name}
        type={type}
        defaultValue={initial}
        required={required}
        className={adminFieldClass}
      />
    </label>
  );
}

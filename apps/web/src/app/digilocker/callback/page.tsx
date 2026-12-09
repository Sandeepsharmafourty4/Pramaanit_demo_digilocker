import { DigiLockerApp } from "@/components/DigiLockerApp";

type CallbackPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DigilockerCallbackPage({
  searchParams,
}: CallbackPageProps) {
  const params = (await searchParams) || {};
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined) query.append(key, item);
      }
    } else if (value !== undefined) {
      query.set(key, value);
    }
  }
  const search = query.toString() ? `?${query.toString()}` : "";

  return (
    <DigiLockerApp initialPath="/digilocker/callback" initialSearch={search} />
  );
}

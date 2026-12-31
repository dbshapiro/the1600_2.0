"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createWriterAction } from "@/app/admin/(panel)/writers/actions";
import { btnPrimary, inputCls } from "./ui";

export function NewWriterForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createWriterAction(name);
          if (!r.ok || !r.data) return setError(r.ok ? "Failed" : r.message);
          router.push(`/admin/writers/${r.data.id}`);
        });
      }}
    >
      <div className="w-56">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New writer's name" className={inputCls} />
      </div>
      <button disabled={pending || !name.trim()} className={btnPrimary}>
        {pending ? "Adding…" : "Add writer"}
      </button>
      {error && <p className="w-full text-sm text-red-600">{error}</p>}
    </form>
  );
}

import React, { useEffect, useState } from "react";
import { Search, Users } from "lucide-react";
import { apiFetch } from "../lib/api";
import { AlertBanner, Badge, Card, PageHeader, Spinner } from "../components/Ui";

interface ContactRow {
  id: string;
  igsid: string;
  username: string | null;
  name: string | null;
  isFollower: boolean | null;
  lastInteractionAt: number;
  lastInboundDmAt: number | null;
  accountUsername: string;
}

export function ContactsPage() {
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      apiFetch<ContactRow[]>(
        `/api/contacts${query ? `?q=${encodeURIComponent(query)}` : ""}`
      )
        .then(setContacts)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        subtitle="Instagram users captured from comment triggers and DM interactions"
        actions={
          <div className="relative w-64">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search @username or IGSID..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        }
      />

      {error && <AlertBanner type="error" message={error} />}

      {loading ? (
        <Spinner />
      ) : contacts.length === 0 ? (
        <Card className="py-12 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium">No contacts recorded yet</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium">IGSID</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">Follower</th>
                <th className="px-4 py-3 font-medium">24h DM Window</th>
                <th className="px-4 py-3 font-medium">Last Interaction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {contacts.map((cnt) => {
                const open24h =
                  cnt.lastInboundDmAt != null &&
                  Date.now() - cnt.lastInboundDmAt < 86_400_000;
                return (
                  <tr key={cnt.id}>
                    <td className="px-4 py-3 font-semibold">
                      @{cnt.username || "unknown"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500">{cnt.igsid}</td>
                    <td className="px-4 py-3">@{cnt.accountUsername}</td>
                    <td className="px-4 py-3">
                      {cnt.isFollower === true ? (
                        <Badge variant="success">Follower</Badge>
                      ) : cnt.isFollower === false ? (
                        <Badge variant="warning">Not Following</Badge>
                      ) : (
                        <Badge variant="neutral">Unchecked</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={open24h ? "info" : "neutral"}>
                        {open24h ? "Open" : "Closed"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(cnt.lastInteractionAt).toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

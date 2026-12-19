"use client";

import React, { useEffect, useState } from "react";
import { api, type SportsTeamInvitation, type SportsTeamMembership } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";

export function TeamInvitations({ manager, teams }: {
  manager: boolean;
  teams: { id: string; name: string }[];
}) {
  const [teamId, setTeamId] = useState("");
  const [email, setEmail] = useState("");
  const [invitations, setInvitations] = useState<SportsTeamInvitation[]>([]);
  const [memberships, setMemberships] = useState<SportsTeamMembership[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (manager) return;
    let active = true;
    Promise.all([api.sports.getMyTeamInvitations(), api.sports.getMyTeams()])
      .then(([pending, joined]) => {
        if (active) {
          setInvitations(pending);
          setMemberships(joined);
          setLoaded(true);
        }
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Unable to load team invitations.");
      });
    return () => { active = false; };
  }, [manager]);

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!teamId) {
      setMessage("Select a team.");
      return;
    }
    const trimmedTarget = email.trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmedTarget)) {
      setMessage("Enter a valid Student User ID (UUID). Email-based invites require backend lookup support.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await api.sports.inviteTeamMember(teamId, trimmedTarget);
      setEmail("");
      setMessage("Invitation sent to the student's sports team inbox.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to send invitation.");
    } finally {
      setBusy(false);
    }
  };

  const respond = async (invitation: SportsTeamInvitation, decision: "accept" | "reject") => {
    setBusy(true);
    setMessage("");
    let updated = false;
    try {
      await api.sports.respondTeamInvitation(invitation.id, decision);
      updated = true;
      setInvitations((previous) => previous.filter((item) => item.id !== invitation.id));
      const [pending, joined] = await Promise.all([api.sports.getMyTeamInvitations(), api.sports.getMyTeams()]);
      setInvitations(pending);
      setMemberships(joined);
      setMessage(`Invitation ${decision === "accept" ? "accepted" : "rejected"}.`);
    } catch (error) {
      setMessage(updated
        ? "Your response was saved, but refreshing failed. Reload to check your teams."
        : error instanceof Error ? error.message : "Unable to respond to invitation.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <h3 className="font-bold">{manager ? "Invite a team member" : "My team invitations"}</h3>
      {message && <p role="status">{message}</p>}
      {manager ? (
        <form onSubmit={invite} className="flex flex-wrap gap-2">
          <CustomSelect aria-label="Team" required value={teamId} onChange={(event) => setTeamId(event.target.value)}>
            <option value="">Select team</option>
            {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </CustomSelect>
          <input type="text" required value={email} onChange={(event) => setEmail(event.target.value)}
            placeholder="Student User ID (UUID)" aria-label="Student User ID (UUID)" className="rounded border p-2 font-mono text-xs" />
          <Button type="submit" disabled={busy}>Send invitation</Button>
        </form>
      ) : (
        <>
          {memberships.map((membership) => (
            <p key={membership.id}>Member: {membership.team.name} ({membership.role})</p>
          ))}
          {!loaded && !message && <p className="text-slate-500">Loading invitations...</p>}
          {!loaded && message && (
            <Button size="sm" disabled={busy} onClick={async () => {
              setBusy(true);
              setMessage("");
              try {
                const [pending, joined] = await Promise.all([api.sports.getMyTeamInvitations(), api.sports.getMyTeams()]);
                setInvitations(pending);
                setMemberships(joined);
                setLoaded(true);
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "Unable to load team invitations.");
              } finally {
                setBusy(false);
              }
            }}>Retry</Button>
          )}
          {loaded && invitations.length === 0 && <p className="text-slate-500">No pending invitations.</p>}
          {invitations.map((invitation) => (
            <div key={invitation.id} className="flex flex-wrap items-center gap-2">
              <span>{invitation.team.name} · {invitation.team.sportName}</span>
              <span className="font-mono text-xs">Code: {invitation.code}</span>
              <Button size="sm" disabled={busy} onClick={() => void respond(invitation, "accept")}>Accept</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void respond(invitation, "reject")}>Reject</Button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

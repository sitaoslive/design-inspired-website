import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";

type VerifiedTotpFactor = {
  id: string;
  status: string;
  friendly_name?: string | null;
};

type Enrollment = {
  id: string;
  qrCode: string;
  secret: string;
};

export function AccountSecurityPanel() {
  const [factor, setFactor] = useState<VerifiedTotpFactor | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [aal, setAal] = useState<{ current: string | null; next: string | null }>({
    current: null,
    next: null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [factorResult, assuranceResult] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (factorResult.error) throw factorResult.error;
    if (assuranceResult.error) throw assuranceResult.error;

    const verified = factorResult.data.totp.find((item) => item.status === "verified") ?? null;
    setFactor(verified);
    setAal({
      current: assuranceResult.data.currentLevel,
      next: assuranceResult.data.nextLevel,
    });

    if (
      verified &&
      assuranceResult.data.nextLevel === "aal2" &&
      assuranceResult.data.currentLevel !== "aal2"
    ) {
      const challenge = await supabase.auth.mfa.challenge({ factorId: verified.id });
      if (challenge.error) throw challenge.error;
      setChallengeId(challenge.data.id);
    } else {
      setChallengeId(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await refresh();
      } catch (cause) {
        if (active)
          setError(cause instanceof Error ? cause.message : "Could not load account security.");
      }
    })();
    return () => {
      active = false;
    };
  }, [refresh]);

  async function beginEnrollment() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Trinity AI authenticator",
      });
      if (result.error) throw result.error;
      const totp = result.data.totp;
      if (!totp?.qr_code || !totp.secret)
        throw new Error("Authenticator setup details were not returned.");
      setEnrollment({ id: result.data.id, qrCode: totp.qr_code, secret: totp.secret });
      const challenge = await supabase.auth.mfa.challenge({ factorId: result.data.id });
      if (challenge.error) throw challenge.error;
      setChallengeId(challenge.data.id);
      setNotice("Scan the QR code with your authenticator app, then enter the six-digit code.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start authenticator setup.");
    } finally {
      setBusy(false);
    }
  }

  async function refreshChallenge() {
    const factorId = enrollment?.id ?? factor?.id;
    if (!factorId) return;
    setBusy(true);
    setError(null);
    try {
      const challenge = await supabase.auth.mfa.challenge({ factorId });
      if (challenge.error) throw challenge.error;
      setChallengeId(challenge.data.id);
      setNotice(
        "A new verification challenge is ready. Enter the current six-digit authenticator code.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start verification.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    const factorId = enrollment?.id ?? factor?.id;
    if (!factorId || !challengeId) {
      setError("Start a verification challenge before entering your code.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: code.trim(),
      });
      if (result.error) throw result.error;
      setEnrollment(null);
      setCode("");
      setNotice("Authenticator verified. This session now has elevated assurance.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The authenticator code could not be verified.",
      );
    } finally {
      setBusy(false);
    }
  }

  const needsChallenge = Boolean(factor && aal.next === "aal2" && aal.current !== "aal2");
  const activeFactorId = enrollment?.id ?? factor?.id;

  return (
    <section className="mt-8 rounded-2xl border border-border bg-card p-6">
      <p className="eyebrow">— Account security</p>
      <h2 className="mt-1 font-display text-3xl">Authenticator protection</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Protect your account with a time-based authenticator code. Workspace owners may need a
        verified second factor before opening sensitive console tools.
      </p>

      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full border border-border px-3 py-1">
          Factor: {factor ? "TOTP verified" : enrollment ? "Setup pending" : "Not enrolled"}
        </span>
        <span className="rounded-full border border-border px-3 py-1">
          Session: {aal.current ?? "Checking…"}
        </span>
      </div>

      {!factor && !enrollment && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void beginEnrollment()}
          className="mt-5 rounded-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Please wait…" : "Set up authenticator"}
        </button>
      )}

      {enrollment && (
        <div className="mt-5 grid gap-4 sm:grid-cols-[auto_1fr]">
          <div className="w-fit rounded-xl bg-white p-3">
            <img src={enrollment.qrCode} alt="Authenticator setup QR code" className="size-44" />
          </div>
          <div className="space-y-2 text-sm">
            <p className="font-semibold">Scan this QR code</p>
            <p className="text-muted-foreground">
              If you cannot scan it, enter this setup key manually:
            </p>
            <code className="block break-all rounded-lg border border-border bg-background p-3 text-xs">
              {enrollment.secret}
            </code>
          </div>
        </div>
      )}

      {(enrollment || needsChallenge) && (
        <form
          onSubmit={(event) => void verify(event)}
          className="mt-5 flex max-w-md flex-col gap-3"
        >
          <label className="text-sm">
            Six-digit authenticator code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              minLength={6}
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 font-mono tracking-[0.3em] outline-hidden focus:border-primary"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || code.length !== 6 || !challengeId || !activeFactorId}
              className="rounded-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-primary-foreground disabled:opacity-50"
            >
              {busy ? "Verifying…" : enrollment ? "Verify and enable" : "Verify session"}
            </button>
            {activeFactorId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void refreshChallenge()}
                className="rounded-full border border-border px-5 py-2.5 text-xs font-bold uppercase tracking-wider disabled:opacity-50"
              >
                Refresh challenge
              </button>
            )}
          </div>
        </form>
      )}

      {factor && !needsChallenge && !enrollment && aal.current === "aal2" && (
        <p className="mt-5 text-sm text-primary">
          Your authenticator is verified for this session.
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm text-primary">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

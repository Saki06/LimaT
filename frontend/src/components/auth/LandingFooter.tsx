"use client";

import Image from "next/image";
import { useState } from "react";
import { Check, Copy, Globe, Mail, Phone, Shield } from "lucide-react";
import { useApp } from "@/context/AppContext";
import type { LocaleCode } from "@/types/lms";

type CopyTarget = "email" | "phone";

const footerCopy: Record<LocaleCode, {
  usefulLinks: string;
  allPortals: string;
  signIn: string;
  support: string;
  supportDescription: string;
  email: string;
  phone: string;
  copyEmail: string;
  copyPhone: string;
  emailCopied: string;
  phoneCopied: string;
  copyFailed: string;
  copyFailedDescription: string;
  social: string;
  language: string;
  copyright: string;
  securePlatform: string;
}> = {
  en: {
    usefulLinks: "Useful links",
    allPortals: "All portals",
    signIn: "Sign in",
    support: "Support",
    supportDescription: "Questions or need a hand? Reach our team.",
    email: "Email support",
    phone: "Call support",
    copyEmail: "Copy support email",
    copyPhone: "Copy support phone number",
    emailCopied: "Support email copied",
    phoneCopied: "Support phone number copied",
    copyFailed: "Couldn't copy",
    copyFailedDescription: "Please try copying the contact details again.",
    social: "Follow Newtoz",
    language: "Language",
    copyright: "All rights reserved.",
    securePlatform: "Secure Tuition Platform",
  },
  si: {
    usefulLinks: "ප්‍රයෝජනවත් සබැඳි",
    allPortals: "සියලු ද්වාර",
    signIn: "පිවිසෙන්න",
    support: "සහාය",
    supportDescription: "ප්‍රශ්න තිබේද? අපගේ කණ්ඩායම අමතන්න.",
    email: "ඊමේල් සහාය",
    phone: "දුරකථන සහාය",
    copyEmail: "සහාය ඊමේල් ලිපිනය පිටපත් කරන්න",
    copyPhone: "සහාය දුරකථන අංකය පිටපත් කරන්න",
    emailCopied: "සහාය ඊමේල් ලිපිනය පිටපත් කරන ලදී",
    phoneCopied: "සහාය දුරකථන අංකය පිටපත් කරන ලදී",
    copyFailed: "පිටපත් කළ නොහැකි විය",
    copyFailedDescription: "සම්බන්ධතා විස්තර නැවත පිටපත් කිරීමට උත්සාහ කරන්න.",
    social: "Newtoz සමඟ සම්බන්ධ වන්න",
    language: "භාෂාව",
    copyright: "සියලුම හිමිකම් ඇවිරිණි.",
    securePlatform: "ආරක්ෂිත උපකාරක පන්ති වේදිකාව",
  },
  ta: {
    usefulLinks: "பயனுள்ள இணைப்புகள்",
    allPortals: "அனைத்து தளங்கள்",
    signIn: "உள்நுழைக",
    support: "ஆதரவு",
    supportDescription: "கேள்விகள் உள்ளனவா? எங்கள் குழுவை அணுகவும்.",
    email: "மின்னஞ்சல் ஆதரவு",
    phone: "தொலைபேசி ஆதரவு",
    copyEmail: "ஆதரவு மின்னஞ்சலை நகலெடுக்கவும்",
    copyPhone: "ஆதரவு தொலைபேசி எண்ணை நகலெடுக்கவும்",
    emailCopied: "ஆதரவு மின்னஞ்சல் நகலெடுக்கப்பட்டது",
    phoneCopied: "ஆதரவு தொலைபேசி எண் நகலெடுக்கப்பட்டது",
    copyFailed: "நகலெடுக்க முடியவில்லை",
    copyFailedDescription: "தொடர்பு விவரங்களை மீண்டும் நகலெடுக்க முயற்சிக்கவும்.",
    social: "Newtoz-ஐப் பின்தொடரவும்",
    language: "மொழி",
    copyright: "அனைத்து உரிமைகளும் பாதுகாக்கப்பட்டவை.",
    securePlatform: "பாதுகாப்பான கல்வித் தளம்",
  },
};

const languageOptions: Array<{ code: LocaleCode; label: string }> = [
  { code: "en", label: "English" },
  { code: "si", label: "සිංහල" },
  { code: "ta", label: "தமிழ்" },
];

const footerSocialLinkClass = "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-white/80 text-muted shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-secondary/60 hover:bg-primary-soft hover:text-primary hover:shadow-md hover:ring-2 hover:ring-secondary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary lg:h-6 lg:w-6";

export function LandingFooter({ onSignIn }: { onSignIn: () => void }) {
  const { locale, setLocale, setLandingPortal, addToast } = useApp();
  const [copiedContact, setCopiedContact] = useState<CopyTarget | null>(null);
  const copy = footerCopy[locale];

  const copyContact = async (target: CopyTarget) => {
    const value = target === "email" ? "support@newtoz.com" : "+94 77 000 0000";

    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const field = document.createElement("textarea");
        field.value = value;
        field.setAttribute("readonly", "true");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Clipboard copy failed");
      }

      setCopiedContact(target);
      window.setTimeout(() => setCopiedContact(null), 1800);
    } catch {
      addToast({ type: "error", title: copy.copyFailed, message: copy.copyFailedDescription });
    }
  };

  const contactCopyButton = (target: CopyTarget) => {
    const copied = copiedContact === target;
    const label = target === "email" ? copy.copyEmail : copy.copyPhone;
    const confirmation = target === "email" ? copy.emailCopied : copy.phoneCopied;

    return (
      <button
        type="button"
        onClick={() => void copyContact(target)}
        aria-label={copied ? confirmation : label}
        title={copied ? confirmation : label}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-muted transition-all duration-200 hover:border-secondary/60 hover:bg-primary-soft hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary lg:h-5 lg:w-5 lg:rounded-md"
      >
        {copied ? <Check className="h-4 w-4 lg:h-3 lg:w-3" aria-hidden="true" /> : <Copy className="h-4 w-4 lg:h-3 lg:w-3" aria-hidden="true" />}
      </button>
    );
  };

  return (
    <footer className="relative z-10 mt-auto overflow-hidden px-2 py-2 lg:h-[76px] lg:shrink-0 lg:py-1">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-[10%] top-0 h-12 rounded-full bg-secondary/10 blur-2xl" />
      <div className="landing-footer__panel relative mx-auto h-full max-w-[1520px] overflow-hidden rounded-2xl border border-border/80 bg-white/95 shadow-xl shadow-primary/5 transition-colors duration-300 dark:shadow-black/20 lg:h-[68px]">
        <span aria-hidden="true" className="landing-footer__watermark">NEWTOZ</span>
        <div className="relative z-10 grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 md:grid-cols-3 lg:flex lg:h-full lg:items-center lg:justify-between lg:gap-1 lg:px-2 lg:py-0 xl:gap-2 xl:px-3">
          <section className="min-w-0 lg:w-[160px] lg:flex-none xl:w-[205px]">
            <div className="flex items-center gap-2">
              <div className="relative h-8 w-8 shrink-0 rounded-xl bg-gradient-to-tr from-primary via-secondary to-accent p-0.5 shadow-sm lg:h-7 lg:w-7">
                <Image src="/images/tozy_icon.jpg" alt="Tozy - Newtoz Mascot" width={32} height={32} unoptimized className="h-full w-full rounded-[10px] bg-white object-cover" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[13px] font-black leading-tight tracking-tight text-foreground">Newtoz</h3>
                <p className="text-[8px] font-extrabold uppercase leading-tight tracking-[0.14em] text-primary">Shape Your Future</p>
              </div>
            </div>
          </section>

          <section className="min-w-0 lg:w-[95px] lg:flex-none xl:w-[140px]">
            <h3 className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-muted">{copy.usefulLinks}</h3>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-semibold lg:gap-x-1 xl:gap-x-2">
              <button type="button" onClick={() => setLandingPortal("gateway")} className="whitespace-nowrap rounded-sm text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary">
                {copy.allPortals}
              </button>
              <button type="button" onClick={onSignIn} className="whitespace-nowrap rounded-sm text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary">
                {copy.signIn}
              </button>
            </div>
          </section>

          <section className="min-w-0 lg:w-[178px] lg:flex-none xl:w-[218px]" aria-label={copy.support}>
            <div className="flex items-baseline gap-2">
              <h3 className="shrink-0 text-[10px] font-extrabold text-foreground">{copy.support}</h3>
              <p className="min-w-0 truncate text-[8px] leading-tight text-muted">{copy.supportDescription}</p>
            </div>
            <div className="mt-1 grid gap-0.5">
              <div className="flex min-w-0 items-center gap-1">
                <Mail className="h-3 w-3 shrink-0 text-secondary" aria-hidden="true" />
                <a href="mailto:support@newtoz.com" className="min-w-0 flex-1 truncate rounded-sm text-[8px] leading-tight text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary">
                  support.newtoz.com · support@newtoz.com
                </a>
                {contactCopyButton("email")}
              </div>
              <div className="flex min-w-0 items-center gap-1">
                <Phone className="h-3 w-3 shrink-0 text-secondary" aria-hidden="true" />
                <a href="tel:+94770000000" className="min-w-0 flex-1 truncate rounded-sm text-[9px] leading-tight text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary">
                  +94 77 000 0000
                </a>
                {contactCopyButton("phone")}
              </div>
            </div>
            <p aria-live="polite" className="sr-only">
              {copiedContact === "email" ? copy.emailCopied : copiedContact === "phone" ? copy.phoneCopied : ""}
            </p>
          </section>

          <section className="min-w-0 lg:w-[112px] lg:flex-none xl:w-[124px]">
            <h3 className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-muted">{copy.social}</h3>
            <div className="flex items-center gap-1">
              <a href="https://facebook.com" target="_blank" rel="noopener noreferrer" aria-label="Facebook" className={footerSocialLinkClass}>
                <svg className="h-4 w-4 lg:h-3 lg:w-3 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.5 1.6-1.5h1.7V4.9c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1V11H8v3h2.5v8h3z" /></svg>
              </a>
              <a href="https://instagram.com" target="_blank" rel="noopener noreferrer" aria-label="Instagram" className={footerSocialLinkClass}>
                <svg className="h-4 w-4 lg:h-3 lg:w-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>
              </a>
              <a href="https://linkedin.com" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn" className={footerSocialLinkClass}>
                <svg className="h-4 w-4 lg:h-3 lg:w-3 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.94V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" /></svg>
              </a>
              <a href="https://youtube.com" target="_blank" rel="noopener noreferrer" aria-label="YouTube" className={footerSocialLinkClass}>
                <svg className="h-4 w-4 lg:h-3 lg:w-3 fill-current" viewBox="0 0 24 24" aria-hidden="true"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5A2.7 2.7 0 0 0 2.4 7.2C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8zM10 15.2V8.8l5.2 3.2-5.2 3.2z" /></svg>
              </a>
            </div>
          </section>

          <section className="min-w-0 lg:w-[150px] lg:flex-none xl:w-[160px]">
            <h3 className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-muted">{copy.language}</h3>
            <div role="group" aria-label={copy.language} className="inline-flex max-w-full rounded-lg border border-border bg-white p-0.5 shadow-sm">
              {languageOptions.map((option) => (
                <button
                  key={option.code}
                  type="button"
                  aria-pressed={locale === option.code}
                  onClick={() => setLocale(option.code)}
                  className={`min-h-10 rounded-md px-2 text-[10px] font-bold transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary lg:min-h-7 lg:px-1.5 ${locale === option.code ? "bg-primary text-white shadow-sm" : "text-muted hover:bg-primary-soft hover:text-primary"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <p className="min-w-0 text-[10px] leading-tight text-muted sm:col-span-2 lg:w-[140px] lg:flex-none lg:text-left lg:text-[9px] xl:w-[190px]">
            &copy; {new Date().getFullYear()} <span className="font-extrabold text-foreground">Newtoz</span>. {copy.copyright}
          </p>

          <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] font-semibold leading-tight text-muted sm:col-span-2 md:col-span-1 lg:w-[120px] lg:flex-none xl:w-[150px]">
            <Shield className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            {copy.securePlatform}
          </span>
        </div>
      </div>
    </footer>
  );
}

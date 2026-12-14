"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/context/AppContext";
import { updateNavigation } from "@/lib/navigation";
import {
  GraduationCap,
  Shield,
  BookOpen,
  FileText,
  ArrowRight,
  Sparkles,
  Zap,
  Check,
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  Trophy,
  Calendar,
  Globe,
  LogIn,
  UserPlus,
  X,
  Maximize2,
  Minimize2,
  ArrowLeft,
  Users,
  Phone,
  ChevronDown,
  MapPin,
  BarChart3,
  CreditCard,
  Send,
  Loader2,
  Sun,
  Moon
} from "lucide-react";
import { TozyAnimatedMascot } from "@/components/tozy";
import { GatewayScene } from "./gateway/GatewayScene";
import { PortalPanel } from "./gateway/PortalPanel";
import { ForgotPasswordModal } from "./ForgotPasswordModal";
import { CheckEmailVerificationCard } from "./CheckEmailVerificationCard";
import { getTranslation } from "@/lib/i18n";
import { isValidPasswordPolicy } from "@/lib/utils";
import { CustomSelect } from "@/components/ui/custom-select";

type SupportedRole = "student" | "parent" | "teacher" | "admin" | "super_admin";
type AuthDisplayMode = "closed" | "drawer" | "fullpage";
export type PortalType = "gateway" | "student" | "parent" | "staff";

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void | Promise<void>;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme: string;
      size: string;
      width: number;
      text: string;
      shape: string;
      logo_alignment: string;
    }
  ) => void;
}

type GoogleWindow = Window & {
  google?: {
    accounts?: {
      id?: GoogleAccountsId;
    };
  };
};

const BANNER_SLIDES = [
  {
    image: "/images/school_banner_1.jpg",
    alt: "Interactive Tuition Classroom - Evolve Beyond",
    caption: "Smart Interactive Tuition Classes & Dedicated Tutors"
  },
  {
    image: "/images/school_banner_2.jpg",
    alt: "Science Practical & Guided Discussions - Evolve Beyond",
    caption: "Interactive Science Practical & Guided Model Paper Discussions"
  },
  {
    image: "/images/school_banner_3.jpg",
    alt: "Revision Batches & Study Library - Evolve Beyond",
    caption: "Trilingual Revision Batches & Past Exam Library"
  },
  {
    image: "/images/student_banner_evolve.jpg",
    alt: "Sri Lankan Students Campus Learning - Evolve Beyond",
    caption: "Holistic Academics, Sports Championships & Leadership"
  }
];

export function LandingView({
  onEnterApp
}: {
  onEnterApp: (role: SupportedRole) => void;
}) {
  const { setCurrentRole, addToast, landingPortal, setLandingPortal, loginUser, loginWithGoogle, registerUser, theme, setTheme, locale } = useApp();
  const searchParams = useSearchParams();
  const authCopy = getTranslation(locale).auth;
  const isDarkGateway = theme === "dark";

  const GOOGLE_CLIENT_ID = "786252089709-nac7u469ercpt25hqjg1jkavga6d70hp.apps.googleusercontent.com";

  // Auto-rotate the student banner image every 3.5 seconds
  const [, setCurrentSlideIndex] = useState(0);
  React.useEffect(() => {
    const timer = setInterval(() => {
      setCurrentSlideIndex((prev) => (prev + 1) % BANNER_SLIDES.length);
    }, 3500);
    return () => clearInterval(timer);
  }, []);

  const portalType = landingPortal;

  const authParam = searchParams.get("auth");
  const authMode: AuthDisplayMode = authParam === "drawer" || authParam === "fullpage" ? authParam : "closed";
  const authTab = searchParams.get("authTab") === "signup" ? "signup" : "login";
  const [fallbackRole, setFallbackRole] = useState<SupportedRole>("student");
  const roleParam = searchParams.get("authRole");
  const selectedRole: SupportedRole =
    roleParam === "student" || roleParam === "parent" || roleParam === "teacher" ||
    roleParam === "admin" || roleParam === "super_admin" ? roleParam : fallbackRole;

  const setAuthMode = (mode: AuthDisplayMode) => {
    updateNavigation((url) => {
      if (mode === "closed") {
        url.searchParams.delete("auth");
        url.searchParams.delete("authTab");
        url.searchParams.delete("authRole");
      } else {
        url.searchParams.set("auth", mode);
        url.searchParams.set("authRole", selectedRole);
      }
    });
  };
  const setAuthTab = (tab: "login" | "signup") => {
    updateNavigation((url) => {
      if (tab === "login") url.searchParams.delete("authTab");
      else url.searchParams.set("authTab", tab);
    });
  };
  const setSelectedRole = (role: SupportedRole) => {
    setFallbackRole(role);
    if (new URL(window.location.href).searchParams.has("auth")) {
      updateNavigation((url) => url.searchParams.set("authRole", role));
    }
  };

  // Sign In Form State (Empty by default for a clean, generic portal)
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);

  // Render Google Identity Services Button
  const isGoogleInitializedRef = useRef(false);
  const googlePropsRef = useRef({
    selectedRole,
    loginWithGoogle,
    setAuthMode,
    onEnterApp,
    addToast,
    locale,
  });

  useEffect(() => {
    googlePropsRef.current = {
      selectedRole,
      loginWithGoogle,
      setAuthMode,
      onEnterApp,
      addToast,
      locale,
    };
  });

  useEffect(() => {
    if (authMode === "closed" || selectedRole === "super_admin") return;

    const renderGoogleBtn = () => {
      const container = document.getElementById("google-signin-btn-login");
      if (!container) return;

      const googleWin = typeof window !== "undefined" ? (window as GoogleWindow) : undefined;
      if (googleWin?.google?.accounts?.id) {
        try {
          if (!isGoogleInitializedRef.current) {
            googleWin.google.accounts.id.initialize({
              client_id: GOOGLE_CLIENT_ID,
              callback: async (response: GoogleCredentialResponse) => {
                if (response.credential) {
                  const currentProps = googlePropsRef.current;
                  const targetRole =
                    currentProps.selectedRole === "parent"
                      ? "parent"
                      : currentProps.selectedRole === "teacher"
                        ? "teacher"
                        : currentProps.selectedRole === "admin"
                          ? "admin"
                          : "student";
                  const res = await currentProps.loginWithGoogle(response.credential, targetRole);
                  if (res.success) {
                    currentProps.onEnterApp(targetRole);
                  } else {
                    currentProps.addToast({
                      type: res.requiresActivation ? "success" : "error",
                      title: res.requiresActivation ? getTranslation(currentProps.locale).auth.activationRequired : "Google Sign-In Failed",
                      message: res.message || "Unable to sign in with Google",
                    });
                  }
                }
              },
            });
            isGoogleInitializedRef.current = true;
          }

          // Measure container width and fit neatly (between 260px and 380px)
          const rect = container.getBoundingClientRect();
          const targetWidth = Math.min(380, Math.max(260, Math.round(rect.width || 360)));

          container.innerHTML = "";
          googleWin.google.accounts.id.renderButton(container, {
            theme: "outline",
            size: "large",
            width: targetWidth,
            text: "continue_with",
            shape: "rectangular",
            logo_alignment: "center",
          });
        } catch (e) {
          console.error("Google Auth render error:", e);
        }
      }
    };

    const googleWin = typeof window !== "undefined" ? (window as GoogleWindow) : undefined;
    if (googleWin && !googleWin.google) {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = renderGoogleBtn;
      document.body.appendChild(script);
    } else {
      renderGoogleBtn();
    }
  }, [authMode, authTab, selectedRole]);


  // Sign Up Form State
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupConfirmPassword, setSignupConfirmPassword] = useState("");
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [studentGrade, setStudentGrade] = useState("");
  const [studentGender, setStudentGender] = useState("");
  const [studentMedium, setStudentMedium] = useState("Tamil Medium");
  const [studentStream, setStudentStream] = useState("");
  const [studentDistrict, setStudentDistrict] = useState("Jaffna");

  const [referralCode, setReferralCode] = useState<string | undefined>(undefined);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("ref");
    if (code) setReferralCode(code.trim());
  }, []);

  const superAdminTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const handleGatewayLogoTap = () => {
    const now = Date.now();
    const state = superAdminTapRef.current;
    const nextCount = now - state.lastAt <= 2000 ? state.count + 1 : 1;
    superAdminTapRef.current = { count: nextCount, lastAt: now };
    if (nextCount >= 5) {
      superAdminTapRef.current = { count: 0, lastAt: 0 };
      openAuth("login", "super_admin");
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        openAuth("login", "super_admin");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const isStudentAL = studentGrade === "Grade 12 (A/L)" || studentGrade === "Grade 13 (A/L)";

  const isValidSriLankanPhone = (phone: string) => {
    const cleaned = phone.trim().replace(/[\s-]/g, "");
    return /^(?:0[1-9]\d{8}|\+94[1-9]\d{8})$/.test(cleaned);
  };

  const isValidEmailAddress = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email.trim());
  };

  const phoneError =
    signupPhone.trim().length > 0 && !isValidSriLankanPhone(signupPhone)
      ? "Enter valid 10-digit SL number (e.g. 0771234567)"
      : "";

  const emailError =
    signupEmail.trim().length > 0 && !isValidEmailAddress(signupEmail)
      ? "Enter a valid email (e.g. name@gmail.com)"
      : "";

  // Sri Lankan Parent-Specific Registration States
  const [parentTitle, setParentTitle] = useState("Mrs.");
  const [parentRelation, setParentRelation] = useState("Mother");
  const [parentPhone, setParentPhone] = useState("");
  const [childPhoneOrId, setChildPhoneOrId] = useState("");
  const [parentConsent, setParentConsent] = useState(true);

  const parentPhoneError =
    parentPhone.trim().length > 0 && !isValidSriLankanPhone(parentPhone)
      ? "Enter valid 10-digit SL number (e.g. 0771234567)"
      : "";

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingVerification, setPendingVerification] = useState<{
    email: string;
    mode: "registration" | "unverified_login";
    roleLabel: string;
  } | null>(null);

  // Pre-fill credentials based on role (Tutor Platform)
  const rolePresetCredentials: Record<SupportedRole, { name: string; email: string; detail: string; school: string }> = {
    student: {
      name: "Sathurjan K.",
      email: "student@apex.edu",
      detail: "2026 A/L Combined Maths",
      school: "Apex Science Academy"
    },
    parent: {
      name: "Mrs. Priyadarshani Kulatunga",
      email: "parent@apex.edu",
      detail: "Parent of Sathurjan K. (Fee & Attendance)",
      school: "Apex Science Academy"
    },
    teacher: {
      name: "Dr. K. Arulnesan",
      email: "teacher@apex.edu",
      detail: "Master Tutor & Course Creator",
      school: "Apex Science Academy"
    },
    admin: {
      name: "Class Operations Admin",
      email: "admin@apex.edu",
      detail: "School Desk Administration",
      school: "Apex Science Academy"
    },
    super_admin: {
      name: "Platform Master Admin",
      email: "superadmin@apex.edu",
      detail: "Global Multi-Tenant SaaS Console",
      school: "Platform Root"
    }
  };

  const handleRoleSelect = (role: SupportedRole) => {
    setSelectedRole(role);
    setPendingVerification(null);
  };

  function openAuth(tab: "login" | "signup", role: SupportedRole = "student", mode: "drawer" | "fullpage" = "drawer") {
    setPendingVerification(null);
    setFallbackRole(role);
    updateNavigation((url) => {
      url.searchParams.set("auth", mode);
      url.searchParams.set("authRole", role);
      if (tab === "signup") url.searchParams.set("authTab", tab);
      else url.searchParams.delete("authTab");
    });
  }

  const handlePortalSwitch = (type: PortalType) => {
    setLandingPortal(type);
    if (type === "student") {
      handleRoleSelect("student");
    } else if (type === "parent") {
      handleRoleSelect("parent");
    } else if (type === "staff") {
      handleRoleSelect("teacher");
    }
  };

  const backendRoleMap: Record<SupportedRole, string> = {
    student: "STUDENT",
    teacher: "TEACHER",
    parent: "PARENT",
    admin: "ADMIN",
    super_admin: "SUPER_ADMIN",
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    // Try real backend authentication
    setIsSubmitting(true);
    try {
      const res = await loginUser(loginEmail.trim().toLowerCase(), loginPassword, backendRoleMap[selectedRole]);
      if (res.success) {
        onEnterApp(selectedRole);
        return;
      } else {
        if (res.requiresEmailVerification) {
          setPendingVerification({
            email: res.email || loginEmail.trim().toLowerCase(),
            mode: "unverified_login",
            roleLabel:
              selectedRole === "teacher"
                ? "Tutor"
                : selectedRole === "parent"
                  ? "Guardian"
                  : "Student",
          });
        }
        addToast({
          type: "error",
          title: res.requiresActivation ? authCopy.activationRequired : res.requiresEmailVerification ? "Email Verification Required" : "Login Failed",
          message: res.message || "Invalid credentials. Please verify your email and password."
        });
        return;
      }
    } catch (err: unknown) {
      addToast({
        type: "error",
        title: "Connection Error",
        message: err instanceof Error ? err.message : "Failed to reach authentication server."
      });
      return;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (signupPassword && signupConfirmPassword && signupPassword !== signupConfirmPassword) {
      addToast({
        type: "error",
        title: "Password Mismatch",
        message: "The passwords entered do not match. Please re-enter."
      });
      return;
    }

    if (!isValidPasswordPolicy(signupPassword)) {
      addToast({ type: "error", title: "Weak Password", message: authCopy.passwordPolicy });
      return;
    }

    // Role-based Registration Enforcement
    if (selectedRole === "parent") {
      if (!signupName.trim() || !signupEmail.trim() || !parentPhone.trim() || !childPhoneOrId.trim()) {
        addToast({
          type: "error",
          title: "Missing Required Details",
          message: "Please fill in Guardian Name, Email Address, Mobile Number, and Student ID."
        });
        return;
      }
      if (!isValidEmailAddress(signupEmail)) {
        addToast({
          type: "error",
          title: "Invalid Email Address",
          message: "Please enter a valid email address (e.g. parent@gmail.com)."
        });
        return;
      }
      if (!isValidSriLankanPhone(parentPhone)) {
        addToast({
          type: "error",
          title: "Invalid Mobile Number",
          message: "Please enter a valid 10-digit Sri Lankan mobile number (e.g. 077 123 4567 or +94771234567)."
        });
        return;
      }
      if (!parentConsent) {
        addToast({
          type: "error",
          title: "Guardian Verification Required",
          message: "Please confirm that you are the legal parent or guardian to monitor tuition records."
        });
        return;
      }

      const nameParts = signupName.trim().split(" ");
      const firstName = nameParts[0] || "Guardian";
      const lastName = nameParts.slice(1).join(" ") || parentTitle;
      const email = signupEmail.trim();
      const pwd = signupPassword;

      setIsSubmitting(true);
      try {
        const res = await registerUser({
          role: "parent",
          firstName,
          lastName,
          email,
          password: pwd,
          phoneNumber: parentPhone.trim(),
          childStudentId: childPhoneOrId.trim()
        });
        if (res.success && res.requiresEmailVerification) {
          setPendingVerification({
            email: res.email || email,
            mode: "registration",
            roleLabel: "Guardian",
          });
          addToast({
            type: "success",
            title: "Verify Your Email",
            message: res.message || `A verification link has been sent to ${email}.`,
          });
          return;
        }
        if (res.success) {
          onEnterApp("parent");
          return;
        } else {
          if (res.requiresEmailVerification) {
            setPendingVerification({
              email: res.email || email,
              mode: "unverified_login",
              roleLabel: "Guardian",
            });
          }
          addToast({
            type: "error",
            title: "Registration Failed",
            message: res.message || "Could not complete registration. Please check your details and try again."
          });
          return;
        }
      } catch (err: unknown) {
        addToast({
          type: "error",
          title: "Registration Error",
          message: err instanceof Error ? err.message : "Failed to reach registration server."
        });
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    // Student / Tutor Registration
    if (!isValidSriLankanPhone(signupPhone)) {
      addToast({
        type: "error",
        title: "Invalid Mobile Number",
        message: "Please enter a valid 10-digit Sri Lankan mobile number (e.g. 077 123 4567 or +94771234567)."
      });
      return;
    }

    if (!isValidEmailAddress(signupEmail)) {
      addToast({
        type: "error",
        title: "Invalid Email Address",
        message: "Please enter a valid email address (e.g. student@gmail.com)."
      });
      return;
    }

    const nameParts = (signupName.trim() || (selectedRole === "teacher" ? "Master Tutor" : "New Student")).split(" ");
    const firstName = nameParts[0];
    const lastName = nameParts.slice(1).join(" ");
    const email = signupEmail.trim();
    const pwd = signupPassword;

    if (email && (selectedRole === "student" || selectedRole === "teacher")) {
      setIsSubmitting(true);
      try {
        const res = await registerUser({
          role: selectedRole,
          firstName,
          lastName,
          email,
          password: pwd,
          phoneNumber: signupPhone.trim(),
          gradeLevel: selectedRole === "student" ? studentGrade : undefined,
          section: selectedRole === "student" ? (isStudentAL ? studentStream : studentMedium) : undefined,
          gender: selectedRole === "student" ? studentGender : undefined,
          medium: selectedRole === "student" ? studentMedium : undefined,
          district: selectedRole === "student" ? studentDistrict : undefined,
          referralCode: selectedRole === "student" ? referralCode : undefined,
          specialization: selectedRole === "teacher" ? "Science & Mathematics" : undefined
        });
        if (res.success && res.requiresEmailVerification) {
          setPendingVerification({
            email: res.email || email,
            mode: "registration",
            roleLabel: selectedRole === "teacher" ? "Tutor" : "Student",
          });
          addToast({
            type: "success",
            title: "Verify Your Email",
            message: res.message || `A verification link has been sent to ${email}.`,
          });
          return;
        }
        if (res.success) {
          onEnterApp(selectedRole);
          return;
        } else {
          if (res.requiresEmailVerification) {
            setPendingVerification({
              email: res.email || email,
              mode: "unverified_login",
              roleLabel: selectedRole === "teacher" ? "Tutor" : "Student",
            });
          }
          addToast({
            type: "error",
            title: "Registration Failed",
            message: res.message || "Could not complete registration. Please check your details and try again."
          });
          return;
        }
      } catch (err: unknown) {
        addToast({
          type: "error",
          title: "Registration Error",
          message: err instanceof Error ? err.message : "Failed to reach registration server."
        });
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    setCurrentRole(selectedRole);
    addToast({
      type: "success",
      title: "Account Created Successfully!",
      message: `Welcome, ${signupName || rolePresetCredentials[selectedRole].name}! Your ${selectedRole === "student" ? "Student" : selectedRole === "teacher" ? "Tutor" : selectedRole} profile has been initialized.`
    });
    onEnterApp(selectedRole);
  };

  // =========================================================================
  // REUSABLE AUTH FORM COMPONENT (Dedicated per role: Student vs Parent vs Tutor)
  // =========================================================================
  const renderAuthContent = () => {
    if (pendingVerification) {
      return (
        <CheckEmailVerificationCard
          email={pendingVerification.email}
          roleLabel={pendingVerification.roleLabel}
          mode={pendingVerification.mode}
          initialCooldownSeconds={pendingVerification.mode === "registration" ? 60 : 0}
          onBackToLogin={() => {
            setPendingVerification(null);
            setAuthTab("login");
          }}
        />
      );
    }

    return (
      <div className="space-y-4">
        {/* Tab Switcher: Sign In vs Create Account */}
        {selectedRole !== "admin" && selectedRole !== "super_admin" ? (
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 text-xs font-bold">
            <button
              type="button"
              onClick={() => setAuthTab("login")}
              className={`py-2 rounded-xl transition-all cursor-pointer ${authTab === "login"
                ? "bg-white text-foreground shadow-xs font-black"
                : "text-slate-500 hover:text-slate-800"
                }`}
            >
              Sign In (Login)
            </button>
            <button
              type="button"
              onClick={() => setAuthTab("signup")}
              className={`py-2 rounded-xl transition-all cursor-pointer ${authTab === "signup"
                ? "bg-white text-foreground shadow-xs font-black"
                : "text-slate-500 hover:text-slate-800"
                }`}
            >
              {selectedRole === "parent"
                ? "Register Guardian"
                : selectedRole === "teacher"
                  ? "Register as Tutor"
                  : "Create Account (Sign Up)"}
            </button>
          </div>
        ) : (
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-amber-600" />
            <span>Restricted Administrative Access • Authorized Personnel Only</span>
          </div>
        )}


        {/* -------------------- SIGN IN TAB CONTENT -------------------- */}
        {authTab === "login" && (
          <div className="space-y-4 pt-1">
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              {/* Standard Password Login (for Student, Parent, Tutor) */}
              <>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    {selectedRole === "student"
                      ? "Student Email Address"
                      : selectedRole === "parent"
                        ? "Parent Email Address"
                        : selectedRole === "admin"
                          ? "Admin Email Address"
                          : selectedRole === "super_admin"
                            ? "Super Admin Master Email"
                            : "Tutor Email Address"}
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder={
                        selectedRole === "student"
                          ? "e.g. student@gmail.com"
                          : selectedRole === "parent"
                            ? "e.g. parent@gmail.com"
                            : selectedRole === "admin"
                              ? "e.g. admin@apex.edu"
                              : selectedRole === "super_admin"
                                ? "e.g. superadmin@apex.edu"
                                : "e.g. tutor@gmail.com"
                      }
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setIsForgotModalOpen(true);
                      }}
                      className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full h-10 pl-9 pr-10 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword(!showPassword)}
                      className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded text-primary focus:ring-0"
                    />
                    <span>Remember me on this device</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-1 disabled:opacity-60 disabled:cursor-not-allowed ${selectedRole === "parent"
                    ? "bg-foreground hover:bg-foreground"
                    : selectedRole === "teacher"
                      ? "bg-accent-hover hover:bg-accent-hover"
                      : selectedRole === "admin"
                        ? "bg-slate-800 hover:bg-slate-900"
                        : selectedRole === "super_admin"
                          ? "bg-slate-900 hover:bg-black text-amber-300 border border-amber-400/40"
                          : "bg-primary hover:bg-primary-hover"
                    }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Signing In...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="h-4 w-4" />
                      <span>
                        Sign In to{" "}
                        {selectedRole === "student"
                          ? "Student Portal"
                          : selectedRole === "parent"
                            ? "Parent Portal"
                            : selectedRole === "admin"
                              ? "Admin Desk"
                              : selectedRole === "super_admin"
                                ? "Super Admin Console"
                                : "Teacher Portal"}
                      </span>
                    </>
                  )}
                </button>

                {/* GOOGLE SIGN IN BUTTON FOR STUDENT / TUTOR / PARENT (NEVER FOR ADMIN / SUPER ADMIN) */}
                {selectedRole !== "super_admin" && selectedRole !== "admin" && (
                  <div className="pt-2">
                    <div className="relative flex py-1.5 items-center">
                      <div className="flex-grow border-t border-slate-200"></div>
                      <span className="flex-shrink mx-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Or continue with
                      </span>
                      <div className="flex-grow border-t border-slate-200"></div>
                    </div>

                    <div className="relative w-full group mt-1.5">
                      {/* Modern Pixel-Perfect Google Sign-In Button Face */}
                      <div className="w-full h-11 px-4 rounded-xl border border-slate-200 bg-white group-hover:bg-slate-50/90 group-hover:border-slate-300 text-slate-700 group-hover:text-slate-900 font-bold text-xs flex items-center justify-center gap-2.5 shadow-xs group-hover:shadow-sm group-active:scale-[0.99] transition-all duration-200 select-none cursor-pointer">
                        <svg className="h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.04h3.86c2.26-2.09 3.685-5.17 3.685-9.14z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3.04c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.26v3.13C3.26 21.36 7.35 24 12 24z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.27 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.62H1.26C.46 8.23 0 10.06 0 12s.46 3.77 1.26 5.38l4.01-3.13z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.35 0 3.26 2.64 1.26 6.62l4.01 3.13c.95-2.85 3.6-4.96 6.73-4.96z"
                          />
                        </svg>
                        <span className="tracking-tight text-[13px] font-semibold text-slate-700 group-hover:text-slate-900">
                          Continue with Google
                        </span>
                      </div>

                      {/* Official Google GSI Iframe (Hidden overlay to intercept clicks safely) */}
                      <div
                        id="google-signin-btn-login"
                        className="absolute inset-0 w-full h-full opacity-0 overflow-hidden cursor-pointer z-10 [&>div]:!w-full [&>div>iframe]:!w-full [&>div>iframe]:!h-full [&>div>iframe]:!scale-125"
                        title="Continue with Google"
                      ></div>
                    </div>
                  </div>
                )}
              </>
            </form>
          </div>
        )}

        {/* -------------------- SIGN UP TAB CONTENT -------------------- */}
        {authTab === "signup" && (
          <form onSubmit={handleSignupSubmit} className="space-y-4 pt-1">
            {/* SPECIALIZED PARENT REGISTRATION FORM */}
            {selectedRole === "parent" ? (
              <div className="space-y-4">
                {/* SECTION 1: GUARDIAN PERSONAL DETAILS */}
                <div className="space-y-3 pt-1">
                  {/* Title + Full Name as single unified row */}
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Guardian Full Name *
                    </label>
                    <div className="flex gap-2">
                      <CustomSelect
                        value={parentTitle}
                        onChange={(e) => setParentTitle(e.target.value)}
                        containerClassName="w-24 shrink-0"
                        className="w-full h-10 px-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-bold focus:outline-none focus:border-foreground cursor-pointer"
                      >
                        <option value="Mrs.">Mrs.</option>
                        <option value="Mr.">Mr.</option>
                        <option value="Dr.">Dr.</option>
                        <option value="Rev.">Rev.</option>
                      </CustomSelect>
                      <div className="relative flex-1 min-w-0">
                        <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={signupName}
                          onChange={(e) => setSignupName(e.target.value)}
                          placeholder="e.g. Priyadarshani Kulatunga"
                          className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground focus:ring-2 focus:ring-foreground/10 transition-all font-medium"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Relationship & Mobile Phone (perfect 2-col alignment with single-line labels) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Relationship *
                      </label>
                      <CustomSelect
                        value={parentRelation}
                        onChange={(e) => setParentRelation(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-medium focus:outline-none focus:border-foreground cursor-pointer"
                      >
                        <option value="Mother">Mother</option>
                        <option value="Father">Father</option>
                        <option value="Legal Guardian">Legal Guardian</option>
                        <option value="Grandparent">Grandparent</option>
                      </CustomSelect>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Mobile No (WhatsApp) *
                      </label>
                      <div className="relative">
                        <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          maxLength={15}
                          value={parentPhone}
                          onChange={(e) => setParentPhone(e.target.value.replace(/[^0-9+\s-]/g, ""))}
                          placeholder="e.g. 077 123 4567"
                          className={`w-full h-10 pl-9 pr-3 rounded-xl bg-white border text-xs text-slate-800 placeholder-slate-400 focus:outline-none transition-all font-medium ${parentPhoneError
                            ? "border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10"
                            : "border-slate-200 focus:border-foreground focus:ring-2 focus:ring-foreground/10"
                            }`}
                        />
                      </div>
                      {parentPhoneError && (
                        <p className="text-[10px] font-bold text-rose-600 mt-1">{parentPhoneError}</p>
                      )}
                    </div>
                  </div>
                  {/* Guardian Email Address */}
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Email Address *
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder="e.g. parent@gmail.com"
                        className={`w-full h-10 pl-9 pr-3 rounded-xl bg-white border text-xs text-slate-800 placeholder-slate-400 focus:outline-none transition-all font-medium ${emailError
                          ? "border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10"
                          : "border-slate-200 focus:border-foreground focus:ring-2 focus:ring-foreground/10"
                          }`}
                      />
                    </div>
                    {emailError && (
                      <p className="text-[10px] font-bold text-rose-600 mt-1">{emailError}</p>
                    )}
                  </div>
                </div>

                {/* SECTION 2: STUDENT / CHILD TUITION RECORD LINKING */}
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  {/* Student ID */}
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Student ID *
                    </label>
                    <div className="relative">
                      <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={childPhoneOrId}
                        onChange={(e) => setChildPhoneOrId(e.target.value)}
                        placeholder="e.g. STU-2026-042"
                        className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 font-mono placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Enter the exact Student ID shown in your child&apos;s Student Portal profile.
                    </p>
                  </div>
                </div>

                {/* SECTION 3: ACCOUNT SECURITY */}
                <div className="space-y-3 pt-3 border-t border-slate-100">

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Create Password *
                      </label>
                      <div className="relative">
                        <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={8}
                          maxLength={128}
                          autoComplete="new-password"
                          value={signupPassword}
                          onChange={(e) => setSignupPassword(e.target.value)}
                          placeholder="Min. 8 chars (A-z, 0-9)"
                          className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword(!showPassword)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Confirm Password *
                      </label>
                      <div className="relative">
                        <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={8}
                          maxLength={128}
                          autoComplete="new-password"
                          value={signupConfirmPassword}
                          onChange={(e) => setSignupConfirmPassword(e.target.value)}
                          placeholder={authCopy.confirmPassword}
                          className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-foreground font-medium"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword(!showPassword)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="pt-1 text-xs">
                    <label className="flex items-start gap-2 cursor-pointer text-slate-600 font-medium select-none">
                      <input
                        type="checkbox"
                        checked={parentConsent}
                        onChange={(e) => setParentConsent(e.target.checked)}
                        className="rounded text-foreground focus:ring-0 mt-0.5"
                      />
                      <span className="text-[11px] leading-relaxed">
                        I verify that I am the legal parent or guardian to monitor tuition fee receipts and attendance.
                      </span>
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-foreground hover:bg-foreground text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Registering Guardian...</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" />
                      <span>Complete Parent Registration & Link Student</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              /* STUDENT & TUTOR REGISTRATION FORM */
              <>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    {selectedRole === "teacher" ? "Tutor / Educator Full Name *" : "Student Full Name *"}
                  </label>
                  <div className="relative">
                    <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder={selectedRole === "teacher" ? "e.g. Dr. K. Arulnesan" : "e.g. Sathurjan Kaveen"}
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium"
                    />
                  </div>
                </div>

                {selectedRole === "student" && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1">
                          Enrolled Grade *
                        </label>
                        <div className="relative">
                          <GraduationCap className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <CustomSelect
                            required
                            value={studentGrade}
                            onChange={(e) => {
                              const val = e.target.value;
                              setStudentGrade(val);
                              if (val !== "Grade 12 (A/L)" && val !== "Grade 13 (A/L)") {
                                setStudentStream("");
                              } else if (!studentStream) {
                                setStudentStream("Physical Science (Maths)");
                              }
                            }}
                            className="w-full h-10 pl-9 pr-8 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium appearance-none cursor-pointer"
                          >
                            <option value="" disabled>Select Grade</option>
                            {[
                              "Grade 6",
                              "Grade 7",
                              "Grade 8",
                              "Grade 9",
                              "Grade 10",
                              "Grade 11 (O/L)",
                              "Grade 12 (A/L)",
                              "Grade 13 (A/L)",
                            ].map((g) => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </CustomSelect>
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1">
                          Gender *
                        </label>
                        <div className="relative">
                          <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                          <CustomSelect
                            required
                            value={studentGender}
                            onChange={(e) => setStudentGender(e.target.value)}
                            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium appearance-none cursor-pointer"
                          >
                            <option value="" disabled>Select Gender</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                          </CustomSelect>
                        </div>
                      </div>
                    </div>

                    {isStudentAL && (
                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1">
                          A/L Subject Stream *
                        </label>
                        <div className="relative">
                          <BookOpen className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                          <CustomSelect
                            required
                            value={studentStream}
                            onChange={(e) => setStudentStream(e.target.value)}
                            className="w-full h-10 pl-9 pr-8 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium appearance-none cursor-pointer"
                          >
                            {[
                              "Physical Science (Maths)",
                              "Biological Science",
                              "Commerce",
                              "Arts",
                              "Engineering Technology",
                              "Bio Systems Technology",
                            ].map((stream) => (
                              <option key={stream} value={stream}>{stream}</option>
                            ))}
                          </CustomSelect>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1">
                          Medium of Study *
                        </label>
                        <div className="relative">
                          <Globe className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                          <CustomSelect
                            required
                            value={studentMedium}
                            onChange={(e) => setStudentMedium(e.target.value)}
                            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium appearance-none cursor-pointer"
                          >
                            {[
                              "Tamil Medium",
                              "English Medium",
                              "Sinhala Medium",
                            ].map((m) => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </CustomSelect>
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1">
                          District / City *
                        </label>
                        <div className="relative">
                          <MapPin className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                          <CustomSelect
                            required
                            value={studentDistrict}
                            onChange={(e) => setStudentDistrict(e.target.value)}
                            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all font-medium appearance-none cursor-pointer"
                          >
                            {[
                              "Jaffna",
                              "Colombo",
                              "Kandy",
                              "Batticaloa",
                              "Vavuniya",
                              "Kilinochchi",
                              "Trincomalee",
                              "Mannar",
                              "Mullaitivu",
                              "Gampaha",
                              "Nuwara Eliya",
                              "Ampara",
                              "Puttalam",
                              "Kurunegala",
                              "Galle",
                              "Matara",
                              "Badulla",
                              "Ratnapura",
                              "Anuradhapura",
                              "Polonnaruwa",
                              "Kegalle",
                              "Kalutara",
                              "Matale",
                              "Hambantota",
                              "Monaragala",
                            ].map((d) => (
                              <option key={d} value={d}>{d}</option>
                            ))}
                          </CustomSelect>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Mobile Number (WhatsApp) *
                    </label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        maxLength={15}
                        value={signupPhone}
                        onChange={(e) => setSignupPhone(e.target.value.replace(/[^0-9+\s-]/g, ""))}
                        placeholder="e.g. 077 123 4567"
                        className={`w-full h-10 pl-9 pr-3 rounded-xl bg-white border text-xs text-slate-800 placeholder-slate-400 focus:outline-none transition-all font-medium ${phoneError
                          ? "border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10"
                          : "border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/10"
                          }`}
                      />
                    </div>
                    {phoneError && (
                      <p className="text-[10px] font-bold text-rose-600 mt-1">{phoneError}</p>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Email Address *
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        placeholder={selectedRole === "teacher" ? "tutor@soloclass.lk" : "student@gmail.com"}
                        className={`w-full h-10 pl-9 pr-3 rounded-xl bg-white border text-xs text-slate-800 placeholder-slate-400 focus:outline-none transition-all font-medium ${emailError
                          ? "border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10"
                          : "border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/10"
                          }`}
                      />
                    </div>
                    {emailError && (
                      <p className="text-[10px] font-bold text-rose-600 mt-1">{emailError}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Create Password *
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        maxLength={128}
                        autoComplete="new-password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="Min. 8 chars (A-z, 0-9)"
                        className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary transition-all font-medium"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword(!showPassword)}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Confirm Password *
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        maxLength={128}
                        autoComplete="new-password"
                        value={signupConfirmPassword}
                        onChange={(e) => setSignupConfirmPassword(e.target.value)}
                        placeholder={authCopy.confirmPassword}
                        className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-primary transition-all font-medium"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword(!showPassword)}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-0.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium select-none">
                    <input
                      type="checkbox"
                      checked={agreeTerms}
                      onChange={(e) => setAgreeTerms(e.target.checked)}
                      className="rounded text-primary focus:ring-0"
                    />
                    <span>I agree to the Newtoz Terms & Privacy Policy</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`w-full text-white font-black text-xs py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer mt-1 disabled:opacity-60 disabled:cursor-not-allowed ${selectedRole === "teacher"
                    ? "bg-accent-hover hover:bg-accent-hover"
                    : "bg-primary hover:bg-primary-hover"
                    }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Creating Account...</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" />
                      <span>Create Account & Join as {selectedRole === "student" ? "Student" : "Tutor"}</span>
                    </>
                  )}
                </button>
              </>
            )}
          </form>
        )}
      </div>
    );
  };

  // =========================================================================
  // VIEW MODE: DEDICATED FULL PAGE VIEW ("new page la varanum")
  // =========================================================================
  if (authMode === "fullpage") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col justify-between selection:bg-primary selection:text-white">
        {/* Full Page Navigation Header */}
        <header className="h-20 border-b border-border bg-white px-6 sm:px-12 flex items-center justify-between sticky top-0 z-40">
          <div className="flex items-center gap-3">
            <div className="relative h-10 w-10 sm:h-12 sm:w-12 rounded-2xl bg-gradient-to-tr from-cyan-400 via-emerald-300 to-amber-300 p-0.5 shadow-sm shrink-0 ring-2 ring-emerald-500/20">
              <Image
                src="/images/tozy_icon.jpg"
                alt="Tozy - Newtoz Mascot"
                width={48}
                height={48}
                unoptimized
                className="w-full h-full object-cover rounded-[14px] bg-white"
              />
              <span className="absolute -top-1 -right-1 text-xs">🪽</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black text-2xl tracking-tight text-foreground">
                  Newtoz
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-primary border border-emerald-200 text-[10px] font-extrabold">
                  newtoz.com
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-primary font-black">
                Shape Your Future • Guided by Tozy 🐘
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setAuthMode("drawer")}
              className="text-xs font-bold text-slate-600 hover:text-primary px-3 py-2 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Switch to Side Drawer mode"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Side Drawer Mode</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthMode("closed")}
              className="text-xs font-black bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl px-4 py-2 transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Home</span>
            </button>
          </div>
        </header>

        {/* Full Page Center Container */}
        <main className="flex-1 max-w-5xl mx-auto w-full p-6 sm:p-10 flex items-center justify-center">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center w-full">
            {/* Left Info Column */}
            <div className="lg:col-span-5 space-y-5 hidden lg:block">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary-soft text-primary border border-primary-soft-border text-xs font-black">
                <span className="h-2 w-2 rounded-full bg-primary" />
                <span>
                  {selectedRole === "student"
                    ? "Student Learning Portal"
                    : selectedRole === "parent"
                      ? "Parent & Guardian Desk"
                      : selectedRole === "admin"
                        ? "Admin Operations Desk"
                        : "Teacher Portal"}
                </span>
              </div>

              <h2 className="text-3xl font-black text-foreground leading-tight">
                {selectedRole === "student"
                  ? "Welcome to your digital tuition classroom."
                  : selectedRole === "parent"
                    ? "Monitor tuition fee receipts and attendance."
                    : selectedRole === "admin"
                      ? "Manage academy operations & tuition administration."
                      : "Empowering tutors & course creators."}
              </h2>

              <p className="text-sm text-slate-600 leading-relaxed">
                {selectedRole === "student"
                  ? "Study course units, download term past papers with marking schemes, complete timed quizzes, and check your rank."
                  : selectedRole === "parent"
                    ? "Upload monthly tuition fee slips, review attendance scan records, and monitor academic progress."
                    : selectedRole === "admin"
                      ? "Oversee student admissions, review tutor courses, reconcile tuition fees, and manage academy batches."
                      : "Publish interactive study notes, schedule online classes, track monthly tuition fee payments, and post instant batch announcements."}
              </p>

              <div className="p-4 rounded-2xl bg-white border border-border shadow-xs space-y-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-accent text-slate-950 font-black flex items-center justify-center text-sm">
                    L
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-foreground">Apex Science &amp; Maths Academy</h4>
                    <p className="text-[10px] text-slate-500">A/L Theory &amp; Revision Batches • Digital Classroom</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-slate-500 font-bold">
                  <Check className="h-3.5 w-3.5 text-primary" />
                  <span>English • සිංහල • தமிழ் Mediums Supported</span>
                </div>
              </div>
            </div>

            {/* Right Form Column */}
            <div className="lg:col-span-7">
              <div className="bg-white border-2 border-primary-soft-border rounded-3xl shadow-xl p-6 sm:p-8 space-y-5 max-w-lg mx-auto">
                <div className="pb-3 border-b border-slate-100">
                  <h3 className="text-xl font-black text-foreground">
                    {authTab === "login" ? "Sign In to Newtoz" : "Create Newtoz Account"}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedRole === "student"
                      ? "Student Learning Portal • Shape Your Future"
                      : selectedRole === "parent"
                        ? "Parent & Guardian Desk"
                        : selectedRole === "admin"
                          ? "Admin Operations Desk"
                          : "Tutor Portal"}
                  </p>
                </div>

                {renderAuthContent()}

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setAuthMode("closed")}
                    className="text-xs font-bold text-slate-500 hover:text-primary transition-colors"
                  >
                    ← Cancel and return to overview
                  </button>
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* Footer */}
        <footer className="border-t border-border bg-white py-6 px-6 text-center text-xs text-slate-500">
          <p className="font-bold text-foreground">Newtoz • Shape Your Future — <span className="text-emerald-700">newtoz.com</span> (Guided by Tozy 🐘🪽)</p>
        </footer>
      </div>
    );
  }

  // =========================================================================
  const renderModernFooter = (dark: boolean, bgClassName: string) => (
    <footer className={`relative z-10 overflow-hidden transition-colors duration-300 ${bgClassName}`}>
      <div className="max-w-[1520px] mx-auto px-4 sm:px-8 lg:px-12 pt-5 pb-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-6">
          {/* Column 1: Brand & Mediums */}
          <div className="space-y-2 text-left">
            <div className="flex items-center gap-2.5">
              <div className="relative h-9 w-9 rounded-xl bg-gradient-to-tr from-cyan-400 via-emerald-300 to-amber-300 p-0.5 shadow-xs shrink-0 ring-1 ring-emerald-500/20">
                <Image
                  src="/images/tozy_icon.jpg"
                  alt="Tozy - Newtoz Mascot"
                  width={36}
                  height={36}
                  unoptimized
                  className="w-full h-full object-cover rounded-[10px] bg-white"
                />
              </div>
              <div>
                <h3
                  className={`text-sm font-black tracking-tight leading-none ${dark ? "text-white" : "text-foreground"}`}
                >
                  Newtoz
                </h3>
                <p
                  className={`text-[9px] font-extrabold uppercase tracking-widest mt-0.5 ${dark ? "text-emerald-300" : "text-primary"}`}
                >
                  Shape Your Future
                </p>
              </div>
            </div>

            <p className={`text-[11px] leading-relaxed max-w-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>
              Sri Lanka&apos;s unified digital tuition &amp; learning platform for students, tutors, and parents.
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${dark
                  ? "bg-emerald-950/80 border-emerald-700/60 text-emerald-300"
                  : "bg-emerald-50 border-emerald-200/70 text-primary"
                  }`}
              >
                English
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${dark
                  ? "bg-sky-950/80 border-sky-700/60 text-sky-300"
                  : "bg-sky-50 border-sky-200/70 text-sky-800"
                  }`}
              >
                සිංහල
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${dark
                  ? "bg-amber-950/80 border-amber-700/60 text-amber-300"
                  : "bg-amber-50 border-amber-200/70 text-amber-800"
                  }`}
              >
                தமிழ்
              </span>
            </div>
          </div>

          {/* Column 2: Support + Follow Us */}
          <div className="flex flex-col items-start sm:items-end gap-3 sm:text-right">
            <div className="space-y-1.5">
              <p
                className={`text-[10px] font-extrabold uppercase tracking-wider ${dark ? "text-slate-400" : "text-primary"}`}
              >
                Do you need any
              </p>
              <h4
                className={`text-lg sm:text-xl font-black uppercase tracking-tight leading-none ${dark ? "text-white" : "text-foreground"}`}
              >
                Support ?
              </h4>
              <ul className={`space-y-1 pt-1 text-xs font-semibold ${dark ? "text-slate-300" : "text-slate-700"}`}>
                <li>
                  <a
                    href="mailto:support@newtoz.com"
                    className={`inline-flex items-center sm:justify-end gap-2 transition-colors ${dark
                      ? "text-amber-300 hover:text-amber-200"
                      : "text-accent-hover hover:text-[#8d5f10]"
                      }`}
                  >
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span>support.newtoz.com</span>
                  </a>
                </li>
                <li>
                  <a
                    href="tel:+94770000000"
                    className={`inline-flex items-center sm:justify-end gap-2 transition-colors ${dark ? "hover:text-emerald-300" : "hover:text-primary"}`}
                  >
                    <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>+94 77 000 0000</span>
                  </a>
                </li>
              </ul>
            </div>

            <div className="flex items-center gap-2.5 pt-0.5">
              <a
                href="https://facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="h-8 w-8 rounded-full bg-[#1877F2] text-white ring-2 ring-[#1877F2]/25 hover:scale-110 transition-transform flex items-center justify-center shadow-xs"
              >
                <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.5 1.6-1.5h1.7V4.9c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1V11H8v3h2.5v8h3z" />
                </svg>
              </a>
              <a
                href="https://instagram.com"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="h-8 w-8 rounded-full bg-[#E1306C] text-white ring-2 ring-[#E1306C]/25 hover:scale-110 transition-transform flex items-center justify-center shadow-xs"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
                </svg>
              </a>
              <a
                href="https://linkedin.com"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="LinkedIn"
                className="h-8 w-8 rounded-full bg-[#0A66C2] text-white ring-2 ring-[#0A66C2]/25 hover:scale-110 transition-transform flex items-center justify-center shadow-xs"
              >
                <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.94V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
                </svg>
              </a>
              <a
                href="https://youtube.com"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="YouTube"
                className="h-8 w-8 rounded-full bg-[#DC2626] text-white ring-2 ring-[#DC2626]/25 hover:scale-110 transition-transform flex items-center justify-center shadow-xs"
              >
                <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5A2.7 2.7 0 0 0 2.4 7.2C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8zM10 15.2V8.8l5.2 3.2-5.2 3.2z" />
                </svg>
              </a>
            </div>
          </div>
        </div>

        {/* Slim Bottom Copyright Bar */}
        <div
          className={`mt-4 pt-3 border-t flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] ${dark ? "border-emerald-800/60 text-slate-400" : "border-emerald-200/60 text-slate-500"}`}
        >
          <p className="text-center sm:text-left">
            &copy; {new Date().getFullYear()}{" "}
            <span className={dark ? "text-white font-extrabold" : "text-foreground font-extrabold"}>
              Newtoz
            </span>
            . All rights reserved.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <span
              className={`inline-flex items-center gap-1 font-semibold ${dark ? "text-emerald-300" : "text-primary"}`}
            >
              <Shield className="h-3 w-3 text-emerald-500" />
              <span>Secure Tuition Platform</span>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );

  // VIEW MODE: STANDARD LANDING PAGE (Student View OR Faculty/Admin View)
  // =========================================================================
  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-foreground flex flex-col justify-between selection:bg-primary selection:text-white">
      {/* Gateway Navigation is seamlessly integrated inside the Gateway canvas below */}

      {/* ----------------- 1. STUDENT PORTAL NAVIGATION ----------------- */}
      {portalType === "student" && (
        <nav className="h-16 sm:h-20 border-b border-emerald-100/60 bg-primary-soft/85 backdrop-blur-md px-3 sm:px-8 flex items-center justify-between sticky top-0 z-40 transition-colors">
          <div
            onClick={() => setLandingPortal("gateway")}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer group hover:opacity-85 transition-opacity"
            title="Return to All Portals"
          >
            <div className="relative h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-gradient-to-tr from-cyan-400 via-emerald-300 to-amber-300 p-0.5 shadow-sm shrink-0 ring-2 ring-emerald-500/20 group-hover:scale-105 transition-transform">
              <Image
                src="/images/tozy_icon.jpg"
                alt="Tozy - Newtoz Mascot"
                width={44}
                height={44}
                unoptimized
                className="w-full h-full object-cover rounded-[14px] bg-white"
              />
              <span className="absolute -top-1 -right-1 text-xs">🪽</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-base sm:text-2xl tracking-tight text-foreground truncate">
                  Newtoz
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-primary font-black hidden sm:block truncate">
                Shape Your Future
              </p>
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openAuth("login", "student", "drawer")}
              className="text-xs font-bold text-slate-700 hover:text-primary px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl hover:bg-white/60 transition-colors flex items-center gap-1 cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5 text-primary" />
              <span>Sign In</span>
            </button>
          </div>
        </nav>
      )}

      {/* ----------------- 2. PARENT PORTAL NAVIGATION ----------------- */}
      {portalType === "parent" && (
        <nav className="h-16 sm:h-20 border-b border-sky-100/60 bg-[#f0f6fc]/85 backdrop-blur-md px-3 sm:px-8 flex items-center justify-between sticky top-0 z-40 transition-colors">
          <div
            onClick={() => setLandingPortal("gateway")}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer group hover:opacity-85 transition-opacity"
            title="Return to All Portals"
          >
            <div className="relative h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-gradient-to-tr from-cyan-400 via-sky-300 to-amber-300 p-0.5 shadow-sm shrink-0 ring-2 ring-sky-500/20 group-hover:scale-105 transition-transform">
              <Image
                src="/images/tozy_icon.jpg"
                alt="Tozy - Newtoz Mascot"
                width={44}
                height={44}
                unoptimized
                className="w-full h-full object-cover rounded-[14px] bg-white"
              />
              <span className="absolute -top-1 -right-1 text-xs">🪽</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-base sm:text-2xl tracking-tight text-foreground truncate">
                  Newtoz
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-foreground font-black hidden sm:block truncate">
                Shape Your Future
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openAuth("login", "parent", "drawer")}
              className="text-xs font-bold text-slate-700 hover:text-foreground px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl hover:bg-white/60 transition-colors flex items-center gap-1 cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5 text-foreground" />
              <span><span className="hidden sm:inline">Guardian </span>Sign In</span>
            </button>
          </div>
        </nav>
      )}

      {/* ----------------- 3. TUTOR / STAFF PORTAL NAVIGATION ----------------- */}
      {portalType === "staff" && (
        <nav className="h-16 sm:h-20 border-b border-amber-200/50 bg-accent-soft/85 backdrop-blur-md px-3 sm:px-8 flex items-center justify-between sticky top-0 z-40 transition-colors">
          <div
            onClick={() => setLandingPortal("gateway")}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer group hover:opacity-85 transition-opacity"
            title="Return to All Portals"
          >
            <div className="relative h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-gradient-to-tr from-amber-400 via-emerald-300 to-cyan-300 p-0.5 shadow-sm shrink-0 ring-2 ring-amber-500/20 group-hover:scale-105 transition-transform">
              <Image
                src="/images/tozy_icon.jpg"
                alt="Tozy - Newtoz Mascot"
                width={44}
                height={44}
                unoptimized
                className="w-full h-full object-cover rounded-[14px] bg-white"
              />
              <span className="absolute -top-1 -right-1 text-xs">🪽</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-base sm:text-2xl tracking-tight text-foreground truncate">
                  Newtoz
                </span>
              </div>
              <p className="text-[9px] uppercase tracking-widest text-primary font-black hidden sm:block truncate">
                Shape Your Future
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openAuth("login", "teacher", "drawer")}
              className="text-xs font-bold text-slate-700 hover:text-primary px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl hover:bg-white/60 transition-colors flex items-center gap-1 cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5 text-primary" />
              <span>Tutor Sign In</span>
            </button>
          </div>
        </nav>
      )}

      {/* ========================================================================= */}
      {/* 0. MINIMALIST GATEWAY (Clean 2 Role Cards: Student & Parent)               */}
      {/* Active when portalType === "gateway"                                       */}
      {/* ========================================================================= */}
      {portalType === "gateway" && (
        <>
          <div
            className={`newtoz-gateway relative flex-1 min-h-dvh flex flex-col justify-between overflow-x-hidden transition-colors duration-300 ${isDarkGateway
              ? "gateway-dark text-slate-100"
              : "bg-gradient-to-b from-primary-soft via-[#ffffff] to-accent-soft text-foreground"
              }`}
          >
            {/* Luminous Ambient Lighting Orbs (flow seamlessly behind transparent header) */}
            <div
              className={`absolute -top-20 -left-20 w-[460px] h-[460px] rounded-full blur-3xl pointer-events-none transition-colors duration-500 ${isDarkGateway ? "bg-emerald-500/20" : "bg-emerald-400/45"
                }`}
            />
            <div
              className={`absolute -top-16 -right-16 w-[460px] h-[460px] rounded-full blur-3xl pointer-events-none transition-colors duration-500 ${isDarkGateway ? "bg-cyan-500/15" : "bg-sky-400/40"
                }`}
            />
            <div
              className={`absolute bottom-10 right-10 w-[420px] h-[420px] rounded-full blur-3xl pointer-events-none transition-colors duration-500 ${isDarkGateway ? "bg-amber-400/10" : "bg-amber-300/45"
                }`}
            />

            {/* Seamless Borderless Gateway Brand Header + Dark/Light Theme Switch */}
            <nav className="relative z-20 h-12 sm:h-14 xl:h-16 bg-transparent px-3 sm:px-8 flex items-center justify-between shrink-0">
              <div
                onClick={handleGatewayLogoTap}
                className="flex items-center gap-2.5 sm:gap-3 min-w-0 select-none"
              >
                <div className="relative h-9 w-9 sm:h-11 sm:w-11 rounded-2xl bg-gradient-to-tr from-cyan-400 via-emerald-300 to-amber-300 p-0.5 shadow-sm shrink-0 ring-2 ring-emerald-500/20">
                  <Image
                    src="/images/tozy_icon.jpg"
                    alt="Tozy - Newtoz Mascot"
                    width={44}
                    height={44}
                    unoptimized
                    loading="eager"
                    className="w-full h-full object-cover rounded-[14px] bg-white"
                  />
                  <span className="absolute -top-1 -right-1 text-xs">🪽</span>
                </div>
                <div className="min-w-0">
                  <span
                    className={`font-black text-base sm:text-2xl tracking-tight block leading-tight transition-colors ${isDarkGateway ? "text-white" : "text-foreground"
                      }`}
                  >
                    Newtoz
                  </span>
                  <p
                    className={`text-[9px] uppercase tracking-widest font-black hidden sm:block transition-colors ${isDarkGateway ? "text-emerald-300" : "text-primary"
                      }`}
                  >
                    Shape Your Future
                  </p>
                </div>
              </div>

              {/* Sleek Light / Dark Theme Toggle Pill */}
              <div
                className={`inline-flex items-center p-1 rounded-full border backdrop-blur-md transition-all shadow-xs ${isDarkGateway
                  ? "bg-foreground/80 border-emerald-500/30"
                  : "bg-white/75 border-emerald-200/80"
                  }`}
                role="group"
                aria-label="Theme switcher"
              >
                <button
                  type="button"
                  onClick={() => setTheme("light")}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-bold transition-all cursor-pointer ${!isDarkGateway
                    ? "bg-primary text-white shadow-xs"
                    : "text-slate-300 hover:text-white"
                    }`}
                  title="Switch to Light Mode"
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme("dark")}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-bold transition-all cursor-pointer ${isDarkGateway
                    ? "bg-secondary text-primary shadow-xs"
                    : "text-slate-600 hover:text-foreground"
                    }`}
                  title="Switch to Dark Mode"
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Dark</span>
                </button>
              </div>
            </nav>

            {/* Cheerful Background Doodles & Motifs */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
              <div className="absolute top-6 left-8 text-amber-400 font-black text-xl animate-pulse">✦</div>
              <div className="absolute top-20 left-20 text-emerald-500/50 font-black text-sm">★</div>
              <div className="absolute top-8 right-12 text-amber-400 font-black text-xl">✦</div>
              <div className="absolute top-24 right-24 text-sky-400/50 font-black text-xs">●</div>
              <div className="absolute top-1/2 left-4 -translate-y-1/2 w-12 h-12 rounded-full border-2 border-dashed border-emerald-400/25" />
              <div className="absolute top-1/2 right-4 -translate-y-1/2 w-14 h-14 rounded-full border-2 border-dashed border-amber-400/25" />
            </div>

            {/* Bottom Dual-Tone Wave Curves */}
            <div className="absolute bottom-0 left-0 right-0 pointer-events-none overflow-hidden leading-none z-0">
              <svg
                viewBox="0 0 1440 220"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-20 sm:h-24 xl:h-32 2xl:h-36"
                preserveAspectRatio="none"
              >
                <path
                  d="M0,60 C320,150 480,20 820,100 C1100,170 1300,70 1440,110 L1440,220 L0,220 Z"
                  fill="var(--color-secondary)"
                  fillOpacity={isDarkGateway ? "0.14" : "0.38"}
                />
                <path
                  d="M0,100 C260,180 540,60 880,130 C1160,190 1340,90 1440,130 L1440,220 L0,220 Z"
                  fill="var(--color-secondary)"
                  fillOpacity={isDarkGateway ? "0.2" : "0.42"}
                />
                <path
                  d="M0,135 C300,70 640,190 980,100 C1220,40 1380,150 1440,120 L1440,220 L0,220 Z"
                  fill="var(--color-accent)"
                  fillOpacity={isDarkGateway ? "0.12" : "0.18"}
                />
                <path
                  d="M0,180 C360,140 720,210 1080,165 C1260,145 1380,195 1440,180 L1440,220 L0,220 Z"
                  fill={isDarkGateway ? "var(--color-primary-hover)" : "var(--color-primary-soft)"}
                  fillOpacity="1"
                />
              </svg>
            </div>

            <main className="relative z-10 flex-1 flex flex-col justify-evenly sm:justify-center gap-1 sm:gap-2 xl:gap-3 px-3 sm:px-6 lg:px-8 py-1.5 sm:py-2 max-w-6xl lg:max-w-7xl mx-auto w-full">
              {/* Tozy Mascot & Welcome Header */}
              <div className="gateway-hero relative text-center flex flex-col items-center justify-center">
                <div className="gateway-scene-stage">
                  <GatewayScene />
                  {/* Animated Floating Tozy Mascot with Wings and Speech */}
                  <div className="gateway-mascot relative z-10">
                    <TozyAnimatedMascot
                      size="lg"
                      showSpeech={true}
                      loading="eager"
                      speechText="Shape Your Future! Pick your portal below ✨"
                    />
                  </div>
                </div>

                <div className="relative z-10 space-y-0.5 sm:space-y-1 px-3 pt-0.5 pb-0.5 sm:pt-2 sm:pb-1">
                  <h1
                    className={`text-xl sm:text-3xl xl:text-4xl font-black tracking-tight leading-tight transition-colors ${isDarkGateway ? "text-white" : "text-foreground"
                      }`}
                  >
                    Welcome to{" "}
                    <span className={isDarkGateway ? "text-emerald-400" : "text-primary"}>
                      Newtoz!
                    </span>
                  </h1>
                  <p
                    className={`text-[11px] sm:text-sm font-black tracking-wider uppercase transition-colors ${isDarkGateway ? "text-emerald-300" : "text-primary"
                      }`}
                  >
                    Shape Your Future
                  </p>
                  <p
                    className={`text-[10px] sm:text-xs font-medium transition-colors ${isDarkGateway ? "text-slate-300" : "text-slate-500"
                      }`}
                  >
                    Your friendly learning journey guided by Tozy
                  </p>
                </div>
              </div>

              {/* 4 Clean Role Cards: Row 1 (Student | Tutor), Row 2 (Parent | Admin) on 2-col mobile grid */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 lg:gap-5 my-1 sm:my-2 max-w-6xl mx-auto w-full items-stretch">
                {/* CARD 1 (Row 1, Col 1): STUDENT */}
                <PortalPanel
                  index={0}
                  className={`group rounded-2xl sm:rounded-3xl border-2 p-2 sm:p-4 xl:p-5 2xl:p-6 flex flex-col items-center justify-between text-center relative overflow-visible ${isDarkGateway ? "border-emerald-500/25" : "border-emerald-300/80"
                    }`}
                >
                  {/* Peeking Tozy Elephant Mascot on Hover / Focus / Tap */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-4 -left-2 sm:-top-6 sm:-left-3 z-20 opacity-0 scale-50 translate-y-3 -rotate-12 group-hover:opacity-100 group-hover:scale-100 group-hover:translate-y-0 group-hover:-rotate-6 group-focus-within:opacity-100 group-focus-within:scale-100 group-focus-within:translate-y-0 group-focus-within:-rotate-6 group-active:opacity-100 group-active:scale-100 group-active:translate-y-0 transition-all duration-300 ease-out"
                  >
                    <Image
                      src="/images/tozy_peek_mascot.png"
                      alt=""
                      width={84}
                      height={60}
                      unoptimized
                      className="w-10 h-auto sm:w-14 object-contain drop-shadow-[0_6px_12px_rgba(23,55,101,0.28)]"
                    />
                  </span>
                  {/* Brush-Splash Character Illustration */}
                  <div className="gateway-card-art relative w-14 h-14 sm:w-28 sm:h-28 xl:w-32 xl:h-32 2xl:w-40 2xl:h-40 flex items-center justify-center mt-0.5 sm:mt-2">
                    <Image
                      src="/images/student_portal_transparent.webp"
                      alt="Student learning with Newtoz"
                      width={160}
                      height={160}
                      unoptimized
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>

                  {/* Pill Button in our Emerald Theme */}
                  <button
                    type="button"
                    onClick={() => handlePortalSwitch("student")}
                    className={`w-full max-w-xs text-white font-black text-xs sm:text-sm xl:text-base py-1.5 sm:py-2.5 xl:py-3 px-3 sm:px-5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer mt-1 sm:mt-1.5 group ${isDarkGateway
                      ? "bg-emerald-600 hover:bg-emerald-500 shadow-emerald-950/60"
                      : "bg-primary hover:bg-primary-hover"
                      }`}
                  >
                    <GraduationCap className="h-3.5 sm:h-5 w-3.5 sm:w-5 shrink-0" />
                    <span>Student</span>
                    <ArrowRight className="h-3.5 sm:h-4 w-3.5 sm:w-4 ml-0.5 sm:ml-1 group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>

                  {/* Subtitle Caption */}
                  <p
                    className={`text-[9.5px] sm:text-xs font-medium mt-1 max-w-xs leading-tight sm:leading-snug ${isDarkGateway ? "text-slate-300" : "text-slate-600"
                      }`}
                  >
                    Shape your future, learn anytime, fly high!
                  </p>
                </PortalPanel>

                {/* CARD 2 (Row 1, Col 2): TUTOR */}
                <PortalPanel
                  index={1}
                  className={`group rounded-2xl sm:rounded-3xl border-2 p-2 sm:p-4 xl:p-5 2xl:p-6 flex flex-col items-center justify-between text-center relative overflow-visible ${isDarkGateway ? "border-amber-400/25" : "border-amber-300/80"
                    }`}
                >
                  {/* Peeking Tozy Elephant Mascot on Hover / Focus / Tap */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-4 -left-2 sm:-top-6 sm:-left-3 z-20 opacity-0 scale-50 translate-y-3 -rotate-12 group-hover:opacity-100 group-hover:scale-100 group-hover:translate-y-0 group-hover:-rotate-6 group-focus-within:opacity-100 group-focus-within:scale-100 group-focus-within:translate-y-0 group-focus-within:-rotate-6 group-active:opacity-100 group-active:scale-100 group-active:translate-y-0 transition-all duration-300 ease-out"
                  >
                    <Image
                      src="/images/tozy_peek_mascot.png"
                      alt=""
                      width={84}
                      height={60}
                      unoptimized
                      className="w-10 h-auto sm:w-14 object-contain drop-shadow-[0_6px_12px_rgba(180,122,22,0.3)]"
                    />
                  </span>
                  {/* Teacher / Educator Character Illustration */}
                  <div className="gateway-card-art relative w-14 h-14 sm:w-28 sm:h-28 xl:w-32 xl:h-32 2xl:w-40 2xl:h-40 flex items-center justify-center mt-0.5 sm:mt-2">
                    <Image
                      src="/images/tutor_portal_transparent.webp"
                      alt="Teacher and Tutor educator with Newtoz"
                      width={160}
                      height={160}
                      unoptimized
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500 rounded-2xl"
                    />
                  </div>

                  {/* Pill Button in Amber / Gold Theme */}
                  <button
                    type="button"
                    onClick={() => handlePortalSwitch("staff")}
                    className="w-full max-w-xs text-white font-black text-xs sm:text-sm xl:text-base py-1.5 sm:py-2.5 xl:py-3 px-3 sm:px-5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer mt-1 sm:mt-1.5 group bg-primary hover:bg-primary-hover"
                  >
                    <BookOpen className="h-3.5 sm:h-5 w-3.5 sm:w-5 shrink-0" />
                    <span>Tutor</span>
                    <ArrowRight className="h-3.5 sm:h-4 w-3.5 sm:w-4 ml-0.5 sm:ml-1 group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>

                  {/* Subtitle Caption */}
                  <p
                    className={`text-[9.5px] sm:text-xs font-medium mt-1 max-w-xs leading-tight sm:leading-snug ${isDarkGateway ? "text-slate-300" : "text-slate-600"
                      }`}
                  >
                    Teach, broadcast notices, manage batches &amp; fees.
                  </p>
                </PortalPanel>

                {/* CARD 3 (Row 2, Col 1): PARENT */}
                <PortalPanel
                  index={2}
                  className={`group rounded-2xl sm:rounded-3xl border-2 p-2 sm:p-4 xl:p-5 2xl:p-6 flex flex-col items-center justify-between text-center relative overflow-visible ${isDarkGateway ? "border-sky-400/25" : "border-sky-300/80"
                    }`}
                >
                  {/* Peeking Tozy Elephant Mascot on Hover / Focus / Tap */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-4 -left-2 sm:-top-6 sm:-left-3 z-20 opacity-0 scale-50 translate-y-3 -rotate-12 group-hover:opacity-100 group-hover:scale-100 group-hover:translate-y-0 group-hover:-rotate-6 group-focus-within:opacity-100 group-focus-within:scale-100 group-focus-within:translate-y-0 group-focus-within:-rotate-6 group-active:opacity-100 group-active:scale-100 group-active:translate-y-0 transition-all duration-300 ease-out"
                  >
                    <Image
                      src="/images/tozy_peek_mascot.png"
                      alt=""
                      width={84}
                      height={60}
                      unoptimized
                      className="w-10 h-auto sm:w-14 object-contain drop-shadow-[0_6px_12px_rgba(30,58,95,0.28)]"
                    />
                  </span>
                  {/* Brush-Splash Character Illustration */}
                  <div className="gateway-card-art relative w-14 h-14 sm:w-28 sm:h-28 xl:w-32 xl:h-32 2xl:w-40 2xl:h-40 flex items-center justify-center mt-0.5 sm:mt-2">
                    <Image
                      src="/images/parent_portal_transparent.webp"
                      alt="Parent reviewing student progress with Newtoz"
                      width={160}
                      height={160}
                      unoptimized
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>

                  {/* Pill Button in our Slate Navy Theme */}
                  <button
                    type="button"
                    onClick={() => handlePortalSwitch("parent")}
                    className={`w-full max-w-xs text-white font-black text-xs sm:text-sm xl:text-base py-1.5 sm:py-2.5 xl:py-3 px-3 sm:px-5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer mt-1 sm:mt-1.5 group ${isDarkGateway
                      ? "bg-sky-700 hover:bg-sky-600"
                      : "bg-foreground hover:bg-foreground"
                      }`}
                  >
                    <Users className="h-3.5 sm:h-5 w-3.5 sm:w-5 shrink-0" />
                    <span>Parent</span>
                    <ArrowRight className="h-3.5 sm:h-4 w-3.5 sm:w-4 ml-0.5 sm:ml-1 group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>

                  {/* Subtitle Caption */}
                  <p
                    className={`text-[9.5px] sm:text-xs font-medium mt-1 max-w-xs leading-tight sm:leading-snug ${isDarkGateway ? "text-slate-300" : "text-slate-600"
                      }`}
                  >
                    Support, monitor, be part of their journey.
                  </p>
                </PortalPanel>

                {/* CARD 4 (Row 2, Col 2): ADMIN */}
                <PortalPanel
                  index={3}
                  className={`group rounded-2xl sm:rounded-3xl border-2 p-2 sm:p-4 xl:p-5 2xl:p-6 flex flex-col items-center justify-between text-center relative overflow-visible ${isDarkGateway ? "border-slate-500/30" : "border-slate-300/90"
                    }`}
                >
                  {/* Peeking Tozy Elephant Mascot on Hover / Focus / Tap */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-4 -left-2 sm:-top-6 sm:-left-3 z-20 opacity-0 scale-50 translate-y-3 -rotate-12 group-hover:opacity-100 group-hover:scale-100 group-hover:translate-y-0 group-hover:-rotate-6 group-focus-within:opacity-100 group-focus-within:scale-100 group-focus-within:translate-y-0 group-focus-within:-rotate-6 group-active:opacity-100 group-active:scale-100 group-active:translate-y-0 transition-all duration-300 ease-out"
                  >
                    <Image
                      src="/images/tozy_peek_mascot.png"
                      alt=""
                      width={84}
                      height={60}
                      unoptimized
                      className="w-10 h-auto sm:w-14 object-contain drop-shadow-[0_6px_12px_rgba(15,23,42,0.3)]"
                    />
                  </span>
                  {/* Administrator Character Illustration */}
                  <div className="gateway-card-art relative w-14 h-14 sm:w-28 sm:h-28 xl:w-32 xl:h-32 2xl:w-40 2xl:h-40 flex items-center justify-center mt-0.5 sm:mt-2">
                    <Image
                      src="/images/admin_portal_transparent.webp"
                      alt="School Principal and Administrator with Newtoz"
                      width={160}
                      height={160}
                      unoptimized
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500 rounded-2xl"
                    />
                  </div>

                  {/* Pill Button in Slate Navy Theme */}
                  <button
                    type="button"
                    onClick={() => openAuth("login", "admin", "drawer")}
                    className={`w-full max-w-xs text-white font-black text-xs sm:text-sm xl:text-base py-1.5 sm:py-2.5 xl:py-3 px-3 sm:px-5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer mt-1 sm:mt-1.5 group ${isDarkGateway
                      ? "bg-slate-700 hover:bg-slate-600 border border-slate-500/40"
                      : "bg-[#1e293b] hover:bg-foreground"
                      }`}
                  >
                    <Shield className="h-3.5 sm:h-5 w-3.5 sm:w-5 shrink-0" />
                    <span>Admin</span>
                    <ArrowRight className="h-3.5 sm:h-4 w-3.5 sm:w-4 ml-0.5 sm:ml-1 group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>

                  {/* Subtitle Caption */}
                  <p
                    className={`text-[9.5px] sm:text-xs font-medium mt-1 max-w-xs leading-tight sm:leading-snug ${isDarkGateway ? "text-slate-300" : "text-slate-600"
                      }`}
                  >
                    Campus governance, school operations &amp; analytics.
                  </p>
                </PortalPanel>
              </div>

              {/* Spacer so wave curves breathe cleanly before footer */}
              <div className="h-4 sm:h-6 xl:h-10" />
            </main>
          </div>

          {/* Compact, Color-Matched Modern Footer for Gateway (Light & Dark synchronized) */}
          {renderModernFooter(
            isDarkGateway,
            isDarkGateway
              ? "bg-gradient-to-b from-foreground to-foreground text-slate-300"
              : "bg-gradient-to-b from-primary-soft-border via-primary-soft-border to-primary-soft-border text-slate-700"
          )}
        </>
      )
      }

      {/* ========================================================================= */}
      {/* 1. STUDENT LANDING PAGE (Active when portalType === "student")           */}
      {/* Creative, Modern, Atmospheric & Attractive (Inheriting Gateway DNA)     */}
      {/* ========================================================================= */}
      {
        portalType === "student" && (
          <div className="relative flex-1 flex flex-col justify-between bg-gradient-to-b from-primary-soft via-[#ffffff] to-accent-soft overflow-x-hidden">
            {/* Luminous Ambient Lighting Orbs (Same as Gateway) */}
            <div className="absolute -top-24 -left-20 w-[500px] h-[500px] rounded-full bg-emerald-300/35 blur-3xl pointer-events-none" />
            <div className="absolute top-1/4 -right-20 w-[500px] h-[500px] rounded-full bg-[#38bdf8]/25 blur-3xl pointer-events-none" />
            <div className="absolute bottom-40 left-10 w-[450px] h-[450px] rounded-full bg-[#fde047]/35 blur-3xl pointer-events-none" />

            {/* Cheerful Background Doodles & Accents */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
              <div className="absolute top-8 left-10 text-amber-400 font-black text-2xl animate-pulse">✦</div>
              <div className="absolute top-28 left-32 text-emerald-500/50 font-black text-sm">★</div>
              <div className="absolute top-12 right-16 text-amber-400 font-black text-xl">✦</div>
              <div className="absolute top-36 right-36 text-sky-400/50 font-black text-sm">●</div>
              <div className="absolute top-1/3 left-6 w-14 h-14 rounded-full border-2 border-dashed border-emerald-400/25" />
              <div className="absolute top-2/3 right-8 w-16 h-16 rounded-full border-2 border-dashed border-amber-400/25" />
            </div>

            <div className="relative z-10 px-4 sm:px-8 lg:px-12 py-8 sm:py-12 max-w-7xl mx-auto w-full space-y-16">
              {/* HERO SECTION WITH IMMERSIVE MODERN CLASSROOM BACKDROP */}
              <section className="relative rounded-3xl sm:rounded-[36px] overflow-hidden border-2 border-emerald-100/80 shadow-lg min-h-[480px] lg:min-h-[540px] flex items-center">
                {/* Full Background Image: Real Sri Lankan Students */}
                <div className="absolute inset-0 z-0">
                  <Image
                    src="/images/student_card_hero.jpg"
                    alt="Sri Lankan Students Studying Collaboratively"
                    width={1200}
                    height={540}
                    unoptimized
                    loading="eager"
                    className="w-full h-full object-cover object-right sm:object-center"
                  />
                  {/* Modern Directional Gradient Overlay (ensures 100% text readability on left while showing students on right) */}
                  <div className="absolute inset-0 bg-gradient-to-r from-primary-soft via-primary-soft/95 sm:via-primary-soft/90 md:via-55% to-white/30 lg:to-transparent" />
                  <div className="absolute inset-0 bg-gradient-to-t from-primary-soft/80 via-transparent to-transparent sm:hidden" />
                </div>

                {/* Foreground Content */}
                <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center p-6 sm:p-10 lg:p-14 w-full">
                  {/* Left Column: Typography & CTAs (Crisp & High-Contrast) */}
                  <div className="lg:col-span-7 space-y-6 max-w-2xl">

                    <div className="space-y-2">
                      <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-[1.12]">
                        Learn anytime, anywhere. <br />
                        <span className="text-primary relative inline-block">
                          Grow your future.
                          <span className="absolute left-0 bottom-1.5 w-full h-3 bg-amber-300/40 -z-10 rounded-full" />
                        </span>
                      </h1>

                      <p className="text-sm sm:text-base lg:text-lg text-slate-700 font-medium max-w-xl leading-relaxed pt-1">
                        Master national curriculum chapters, practice with 12,000+ past papers with official marking schemes, take timed online exams, and compete in all-island sports championships.
                      </p>
                    </div>

                    {/* Main Action Buttons */}
                    <div className="flex items-center gap-3 pt-1 w-full">
                      <button
                        type="button"
                        onClick={() => openAuth("signup", "student", "drawer")}
                        className="bg-primary hover:bg-primary-hover text-white font-black text-sm px-7 py-3.5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto group"
                      >
                        <GraduationCap className="h-4 sm:h-5 w-4 sm:w-5" />
                        <span>Join as Student</span>
                        <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* ========================================================= */}
              {/* 5 CREATIVE "STUDY STATIONS" (VISUAL DISCOVERY CARDS)      */}
              {/* ========================================================= */}
              <section className="space-y-6 pt-4">
                <div className="text-center max-w-xl mx-auto space-y-1.5">
                  <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-foreground">
                    Your Complete Digital Learning Studio
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600">
                    Explore notes, video archives, past paper marking schemes, and student services.
                  </p>
                </div>

                {/* 5 Clean, Tactile Cards (Using local photos) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                  {/* Card 1: Research Archive */}
                  <div
                    onClick={() => {
                      addToast({
                        type: "info",
                        title: "Past Papers & Marking Archive",
                        message: "Official G.C.E. O/L & A/L past papers with verified step-by-step schemes."
                      });
                      openAuth("login", "student", "drawer");
                    }}
                    className="group bg-white rounded-3xl p-3 border-2 border-emerald-100/70 hover:border-primary shadow-sm hover:shadow-xl -translate-y-0 hover:-translate-y-1.5 transition-all duration-300 cursor-pointer flex flex-col items-center text-center"
                  >
                    <div className="w-full aspect-[4/3] rounded-2xl overflow-hidden mb-3 relative bg-slate-100 shadow-inner">
                      <Image
                        src="/images/card_archive.jpg"
                        alt="Research Archive"
                        width={320}
                        height={240}
                        unoptimized
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-foreground group-hover:text-primary transition-colors">
                      Research Archive
                    </h4>
                    <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Past Papers &amp; Schemes</p>
                  </div>

                  {/* Card 2: Video Repository */}
                  <div
                    onClick={() => {
                      addToast({
                        type: "info",
                        title: "Video Masterclasses",
                        message: "Rewatch recorded classroom units, theory explanations & science practicals."
                      });
                      openAuth("login", "student", "drawer");
                    }}
                    className="group bg-white rounded-3xl p-3 border-2 border-emerald-100/70 hover:border-primary shadow-sm hover:shadow-xl -translate-y-0 hover:-translate-y-1.5 transition-all duration-300 cursor-pointer flex flex-col items-center text-center"
                  >
                    <div className="w-full aspect-[4/3] rounded-2xl overflow-hidden mb-3 relative bg-slate-100 shadow-inner">
                      <Image
                        src="/images/card_video.jpg"
                        alt="Video Repository"
                        width={320}
                        height={240}
                        unoptimized
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-foreground group-hover:text-primary transition-colors">
                      Video Repository
                    </h4>
                    <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Recorded Lessons</p>
                  </div>

                  {/* Card 3: Online Library */}
                  <div
                    onClick={() => {
                      addToast({
                        type: "info",
                        title: "Digital Study Library",
                        message: "Access trilingual textbooks, unit notes, mind maps and chapter tutes."
                      });
                      openAuth("login", "student", "drawer");
                    }}
                    className="group bg-white rounded-3xl p-3 border-2 border-emerald-100/70 hover:border-primary shadow-sm hover:shadow-xl -translate-y-0 hover:-translate-y-1.5 transition-all duration-300 cursor-pointer flex flex-col items-center text-center"
                  >
                    <div className="w-full aspect-[4/3] rounded-2xl overflow-hidden mb-3 relative bg-slate-100 shadow-inner">
                      <Image
                        src="/images/card_library.jpg"
                        alt="Online Library"
                        width={320}
                        height={240}
                        unoptimized
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-foreground group-hover:text-primary transition-colors">
                      Online Library
                    </h4>
                    <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Books, Tutes &amp; Notes</p>
                  </div>

                  {/* Card 4: Student Help Desk */}
                  <div
                    onClick={() => {
                      addToast({
                        type: "info",
                        title: "Student Help Desk",
                        message: "Ask academic questions, submit query tickets, and get teacher guidance."
                      });
                      openAuth("login", "student", "drawer");
                    }}
                    className="group bg-white rounded-3xl p-3 border-2 border-emerald-100/70 hover:border-primary shadow-sm hover:shadow-xl -translate-y-0 hover:-translate-y-1.5 transition-all duration-300 cursor-pointer flex flex-col items-center text-center"
                  >
                    <div className="w-full aspect-[4/3] rounded-2xl overflow-hidden mb-3 relative bg-slate-100 shadow-inner">
                      <Image
                        src="/images/card_helpdesk.jpg"
                        alt="Student Help Desk"
                        width={320}
                        height={240}
                        unoptimized
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-foreground group-hover:text-primary transition-colors">
                      Student Help Desk
                    </h4>
                    <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Advising &amp; Guidance</p>
                  </div>

                  {/* Card 5: Sports & Championship Hub */}
                  <div
                    onClick={() => {
                      addToast({
                        type: "info",
                        title: "Eezhagam Sports Hub",
                        message: "Check inter-school match schedules, team rosters, and championship standings."
                      });
                      openAuth("login", "student", "drawer");
                    }}
                    className="group bg-white rounded-3xl p-3 border-2 border-emerald-100/70 hover:border-primary shadow-sm hover:shadow-xl -translate-y-0 hover:-translate-y-1.5 transition-all duration-300 cursor-pointer flex flex-col items-center text-center col-span-2 sm:col-span-1"
                  >
                    <div className="w-full aspect-[4/3] rounded-2xl overflow-hidden mb-3 relative bg-slate-100 shadow-inner">
                      <Image
                        src="/images/card_service.jpg"
                        alt="Sports Championship"
                        width={320}
                        height={240}
                        unoptimized
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-foreground group-hover:text-primary transition-colors">
                      Sports &amp; Games
                    </h4>
                    <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Scores &amp; Tournaments</p>
                  </div>
                </div>
              </section>

              {/* ========================================================= */}
              {/* WHY STUDENTS LOVE LEARNING HERE (CREATIVE 4 PILLARS)      */}
              {/* ========================================================= */}
              <section className="space-y-6 pt-2">
                <div className="text-center max-w-xl mx-auto space-y-1.5">
                  <h2 className="text-2xl sm:text-3xl font-black text-foreground">
                    Everything You Need to Succeed
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 sm:gap-5">
                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-emerald-100/80 hover:border-primary transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center font-black">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Syllabus-Aligned Units</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      National curriculum chapters broken into bite-sized 15-minute lessons with summaries for all school grades (Grades 1–13).
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-amber-100/80 hover:border-accent-hover transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-accent-soft text-accent-hover flex items-center justify-center font-black">
                      <Zap className="h-5 w-5 text-amber-500" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Real Exam Simulations</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Timed online tests with automatic mark calculation, answer keys, and district leaderboard standings.
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-sky-100/80 hover:border-sky-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-sky-50 text-sky-700 flex items-center justify-center font-black">
                      <FileText className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Teacher Homework Markings</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Upload homework files easily and receive verified marks, written teacher feedback, and rubrics.
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-emerald-100/80 hover:border-emerald-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-black">
                      <Trophy className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Sports &amp; Academics Balance</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Participate in inter-school tournaments, register athletic squads, track live fixtures, and celebrate medal tallies.
                    </p>
                  </div>
                </div>
              </section>

              {/* ========================================================= */}
              {/* CHEERFUL CLOSING CALLOUT & ROLE SWITCHER (GATEWAY DNA)    */}
              {/* ========================================================= */}
              <section className="text-center pt-6 pb-2 space-y-4">
                <div className="flex items-center justify-center gap-2 text-amber-500 font-black text-xs sm:text-sm tracking-widest">
                  <span>˗ˏˋ</span>
                  <p className="font-extrabold text-sm sm:text-base text-slate-800 tracking-wide">
                    Together for a Smarter Tomorrow
                  </p>
                  <span>ˎˊ˗</span>
                </div>

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => openAuth("signup", "student", "drawer")}
                    className="bg-primary hover:bg-primary-hover text-white font-black text-sm py-3 px-8 rounded-full shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer group"
                  >
                    <GraduationCap className="h-4 w-4" />
                    <span>Join Newtoz Student Station Now</span>
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>
              </section>
            </div>

            {/* Bottom Dual-Tone Wave Curves (Exact Same as Gateway) */}
            <div className="relative pointer-events-none overflow-hidden leading-none z-0 mt-8">
              <svg
                viewBox="0 0 1440 220"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-20 sm:h-28 lg:h-32"
                preserveAspectRatio="none"
              >
                <path
                  d="M0,60 C320,150 480,20 820,100 C1100,170 1300,70 1440,110 L1440,220 L0,220 Z"
                  fill="#38bdf8"
                  fillOpacity="0.4"
                />
                <path
                  d="M0,100 C260,180 540,60 880,130 C1160,190 1340,90 1440,130 L1440,220 L0,220 Z"
                  fill="var(--color-secondary)"
                  fillOpacity="0.45"
                />
                <path
                  d="M0,135 C300,70 640,190 980,100 C1220,40 1380,150 1440,120 L1440,220 L0,220 Z"
                  fill="#fde047"
                  fillOpacity="0.6"
                />
                <path
                  d="M0,180 C360,140 720,210 1080,165 C1260,145 1380,195 1440,180 L1440,220 L0,220 Z"
                  fill="#fef8eb"
                  fillOpacity="0.85"
                />
              </svg>
            </div>
          </div>
        )
      }

      {/* ========================================================================= */}
      {/* 2. PARENT LANDING PAGE (Active when portalType === "parent")              */}
      {/* Creative, Modern, Atmospheric & Attractive (Inheriting Gateway DNA)     */}
      {/* ========================================================================= */}
      {
        portalType === "parent" && (
          <div className="relative flex-1 flex flex-col justify-between bg-gradient-to-b from-[#f0f6fc] via-[#ffffff] to-[#eef5fc] overflow-x-hidden">
            {/* Luminous Ambient Lighting Orbs */}
            <div className="absolute -top-24 -left-20 w-[500px] h-[500px] rounded-full bg-sky-300/35 blur-3xl pointer-events-none" />
            <div className="absolute top-1/4 -right-20 w-[500px] h-[500px] rounded-full bg-indigo-300/25 blur-3xl pointer-events-none" />
            <div className="absolute bottom-40 left-10 w-[450px] h-[450px] rounded-full bg-emerald-300/25 blur-3xl pointer-events-none" />

            {/* Cheerful Background Doodles & Accents */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
              <div className="absolute top-8 left-10 text-sky-400 font-black text-2xl animate-pulse">✦</div>
              <div className="absolute top-28 left-32 text-indigo-400/50 font-black text-sm">★</div>
              <div className="absolute top-12 right-16 text-sky-400 font-black text-xl">✦</div>
              <div className="absolute top-36 right-36 text-emerald-400/50 font-black text-sm">●</div>
              <div className="absolute top-1/3 left-6 w-14 h-14 rounded-full border-2 border-dashed border-sky-300/30" />
              <div className="absolute top-2/3 right-8 w-16 h-16 rounded-full border-2 border-dashed border-indigo-300/30" />
            </div>

            <div className="relative z-10 px-4 sm:px-8 lg:px-12 py-8 sm:py-12 max-w-7xl mx-auto w-full space-y-16">
              {/* HERO SECTION */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                {/* Left Column: Typography & CTAs */}
                <div className="lg:col-span-7 space-y-6">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-[1.12]">
                      Stay connected with your <br />
                      <span className="text-foreground relative inline-block">
                        child&apos;s daily learning.
                        <span className="absolute left-0 bottom-1.5 w-full h-3 bg-sky-200/50 -z-10 rounded-full" />
                      </span>
                    </h1>

                    <p className="text-sm sm:text-base lg:text-lg text-slate-600 max-w-xl leading-relaxed pt-1">
                      Track class attendance, examine test rankings, chat with tutors, review homework completion, and upload monthly tuition payment slips with complete peace of mind.
                    </p>
                  </div>

                  {/* Main Action Buttons */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1 w-full">
                    <button
                      type="button"
                      onClick={() => openAuth("login", "parent", "drawer")}
                      className="bg-foreground hover:bg-foreground text-white font-black text-sm px-7 py-3.5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto group"
                    >
                      <LogIn className="h-4 sm:h-5 w-4 sm:w-5" />
                      <span>Guardian Sign In</span>
                      <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openAuth("signup", "parent", "drawer")}
                      className="bg-white/90 backdrop-blur-xs border-2 border-sky-100 hover:border-foreground text-slate-800 font-extrabold text-sm px-6 py-3.5 rounded-full shadow-xs hover:shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto"
                    >
                      <UserPlus className="h-4 w-4 text-foreground" />
                      <span>Register Parent Account</span>
                    </button>
                  </div>
                </div>

                {/* Right Column: Clean, Cheerful Parent Illustration Card (Matching Gateway DNA) */}
                <div className="lg:col-span-5 flex items-center justify-center">
                  <div className="group relative w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-md border-2 border-sky-100 hover:border-foreground shadow-sm hover:shadow-xl transition-all duration-300 p-6 sm:p-8 flex flex-col items-center justify-between text-center overflow-hidden">
                    {/* Floating Tag */}
                    <div className="absolute top-4 right-4 bg-sky-50 text-foreground text-[10px] font-black px-2.5 py-1 rounded-full border border-sky-200 shadow-2xs">
                      Guardian Desk
                    </div>

                    {/* Brush-Splash Character Illustration */}
                    <div className="relative w-40 h-40 sm:w-48 sm:h-48 lg:w-52 lg:h-52 flex items-center justify-center my-2">
                      <Image
                        src="/images/parent_brush_portrait.jpg"
                        alt="Parent monitoring student progress"
                        width={208}
                        height={208}
                        unoptimized
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
                      />
                    </div>

                    {/* Clean Caption & Badge */}
                    <div className="space-y-1 mt-2">
                      <h3 className="text-base sm:text-lg font-black text-foreground">
                        Parent &amp; Guardian Portal
                      </h3>
                      <p className="text-xs text-slate-600 font-medium max-w-xs">
                        Monitor progress, attendance &amp; fees with real-time confidence.
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* 4 FEATURE PILLARS FOR PARENTS */}
              <section className="space-y-6 pt-2">
                <div className="text-center max-w-xl mx-auto space-y-1.5">
                  <h2 className="text-2xl sm:text-3xl font-black text-foreground">
                    Designed for Sri Lankan Parents &amp; Guardians
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 sm:gap-5">
                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-sky-100/80 hover:border-foreground transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-[#f0f6fc] text-foreground flex items-center justify-center font-black">
                      <Calendar className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Attendance &amp; Leave</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Real-time class entry check-in status, official leave request submissions, and monthly attendance reports.
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-emerald-100/80 hover:border-emerald-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-primary-soft text-emerald-700 flex items-center justify-center font-black">
                      <FileText className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Term Report Cards</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Download certified term examination report cards with subject rankings, tutor remarks, and grade trends.
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-indigo-100/80 hover:border-indigo-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-black">
                      <Mail className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Tutor Communications</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Secure two-way messaging with course tutors and sports coaches to monitor academic and athletic progress.
                    </p>
                  </div>

                  <div className="p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-amber-100/80 hover:border-accent-hover transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-accent-soft text-accent-hover flex items-center justify-center font-black">
                      <Shield className="h-5 w-5 text-amber-600" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Fee Receipts &amp; Slips</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Upload bank deposit slips or pay tuition fees online with verified digital receipt tracking.
                    </p>
                  </div>
                </div>
              </section>

              {/* CHEERFUL CLOSING CALLOUT & ROLE SWITCHER (GATEWAY DNA) */}
              <section className="text-center pt-6 pb-2 space-y-4">
                <div className="flex items-center justify-center gap-2 text-sky-500 font-black text-xs sm:text-sm tracking-widest">
                  <span>˗ˏˋ</span>
                  <p className="font-extrabold text-sm sm:text-base text-slate-800 tracking-wide">
                    Together for a Smarter Tomorrow
                  </p>
                  <span>ˎˊ˗</span>
                </div>

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => openAuth("signup", "parent", "drawer")}
                    className="bg-foreground hover:bg-foreground text-white font-black text-sm py-3 px-8 rounded-full shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer group"
                  >
                    <Users className="h-4 w-4" />
                    <span>Join Newtoz Guardian Desk Now</span>
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>
              </section>
            </div>

            {/* Bottom Dual-Tone Wave Curves */}
            <div className="relative pointer-events-none overflow-hidden leading-none z-0 mt-8">
              <svg
                viewBox="0 0 1440 220"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-20 sm:h-28 lg:h-32"
                preserveAspectRatio="none"
              >
                <path
                  d="M0,60 C320,150 480,20 820,100 C1100,170 1300,70 1440,110 L1440,220 L0,220 Z"
                  fill="#38bdf8"
                  fillOpacity="0.4"
                />
                <path
                  d="M0,100 C260,180 540,60 880,130 C1160,190 1340,90 1440,130 L1440,220 L0,220 Z"
                  fill="#60a5fa"
                  fillOpacity="0.4"
                />
                <path
                  d="M0,135 C300,70 640,190 980,100 C1220,40 1380,150 1440,120 L1440,220 L0,220 Z"
                  fill="#93c5fd"
                  fillOpacity="0.5"
                />
                <path
                  d="M0,180 C360,140 720,210 1080,165 C1260,145 1380,195 1440,180 L1440,220 L0,220 Z"
                  fill="#eef5fc"
                  fillOpacity="0.85"
                />
              </svg>
            </div>
          </div>
        )
      }

      {/* ========================================================================= */}
      {/* 3. TUTOR LANDING PAGE (Active when portalType === "staff")                */}
      {/* Creative, Modern, Atmospheric & Attractive (Inheriting Gateway DNA)     */}
      {/* ========================================================================= */}
      {
        portalType === "staff" && (
          <div className="relative flex-1 flex flex-col justify-between bg-gradient-to-b from-accent-soft via-[#ffffff] to-primary-soft overflow-x-hidden">
            {/* Luminous Ambient Lighting Orbs */}
            <div className="absolute -top-24 -left-20 w-[500px] h-[500px] rounded-full bg-amber-300/35 blur-3xl pointer-events-none" />
            <div className="absolute top-1/4 -right-20 w-[500px] h-[500px] rounded-full bg-emerald-300/30 blur-3xl pointer-events-none" />
            <div className="absolute bottom-40 left-10 w-[450px] h-[450px] rounded-full bg-sky-300/25 blur-3xl pointer-events-none" />

            {/* Cheerful Background Doodles & Accents */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
              <div className="absolute top-8 left-10 text-amber-500 font-black text-2xl animate-pulse">✦</div>
              <div className="absolute top-28 left-32 text-emerald-500/50 font-black text-sm">★</div>
              <div className="absolute top-12 right-16 text-amber-500 font-black text-xl">✦</div>
              <div className="absolute top-36 right-36 text-sky-400/50 font-black text-sm">●</div>
              <div className="absolute top-1/3 left-6 w-14 h-14 rounded-full border-2 border-dashed border-amber-300/30" />
              <div className="absolute top-2/3 right-8 w-16 h-16 rounded-full border-2 border-dashed border-emerald-300/30" />
            </div>

            <div className="relative z-10 px-4 sm:px-8 lg:px-12 py-8 sm:py-12 max-w-7xl mx-auto w-full space-y-16">
              {/* HERO SECTION */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                {/* Left Column: Typography & CTAs */}
                <div className="lg:col-span-7 space-y-6">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground leading-[1.12]">
                      Lead your private tuition <br />
                      <span className="text-accent-hover relative inline-block">
                        with total autonomy.
                        <span className="absolute left-0 bottom-1.5 w-full h-3 bg-amber-200/50 -z-10 rounded-full" />
                      </span>
                    </h1>

                    <p className="text-sm sm:text-base lg:text-lg text-slate-600 max-w-xl leading-relaxed pt-1">
                      Everything an independent tuition master needs: publish courses, broadcast announcements directly to students&apos; learning feeds, run timed quizzes, verify bank fee slips, and monitor live attendance.
                    </p>
                  </div>

                  {/* Main Action Buttons */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1 w-full">
                    <button
                      type="button"
                      onClick={() => openAuth("signup", "teacher", "drawer")}
                      className="bg-accent-hover hover:bg-[#8d5f10] text-white font-black text-sm px-7 py-3.5 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto group"
                    >
                      <UserPlus className="h-4 sm:h-5 w-4 sm:w-5" />
                      <span>Register as Tutor</span>
                      <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openAuth("login", "teacher", "drawer")}
                      className="bg-white/90 backdrop-blur-xs border-2 border-amber-100 hover:border-accent-hover text-slate-800 font-extrabold text-sm px-6 py-3.5 rounded-full shadow-xs hover:shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto"
                    >
                      <LogIn className="h-4 w-4 text-accent-hover" />
                      <span>Tutor Sign In</span>
                    </button>
                  </div>
                </div>

                {/* Right Column: Clean, Cheerful Tutor Illustration Card (Matching Gateway DNA) */}
                <div className="lg:col-span-5 flex items-center justify-center">
                  <div className="group relative w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-md border-2 border-amber-100 hover:border-accent-hover shadow-sm hover:shadow-xl transition-all duration-300 p-6 sm:p-8 flex flex-col items-center justify-between text-center overflow-hidden">
                    {/* Floating Tag */}
                    <div className="absolute top-4 right-4 bg-amber-50 text-amber-900 text-[10px] font-black px-2.5 py-1 rounded-full border border-amber-200 shadow-2xs">
                      Tutor Studio
                    </div>

                    {/* Brush-Splash Character Illustration */}
                    <div className="relative w-40 h-40 sm:w-48 sm:h-48 lg:w-52 lg:h-52 flex items-center justify-center my-2">
                      <Image
                        src="/images/tutor_brush_portrait.jpg"
                        alt="Tutor educator"
                        width={208}
                        height={208}
                        unoptimized
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
                      />
                    </div>

                    {/* Clean Caption & Badge */}
                    <div className="space-y-1 mt-2">
                      <h3 className="text-base sm:text-lg font-black text-foreground">
                        Tutor Command Center
                      </h3>
                      <p className="text-xs text-slate-600 font-medium max-w-xs">
                        Manage students, batches, notices &amp; fee settlements seamlessly.
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* 6 EDUCATOR CAPABILITIES GRID */}
              <section className="space-y-6 pt-2">
                <div className="text-center max-w-2xl mx-auto space-y-1.5">
                  <h2 className="text-2xl sm:text-3xl font-black text-foreground">
                    Everything You Need to Run Your Classes
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600">
                    Replace fragmented WhatsApp groups and paper receipts with a unified, professional academy system.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 sm:gap-5">
                  {/* Feature 1 */}
                  <div className="lg:col-span-2 p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-amber-100/80 hover:border-accent-hover transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-accent-soft text-accent-hover flex items-center justify-center font-black">
                      <Send className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Live Student Noticeboard</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Post high-priority announcements, homework tasks, and class notices with edit, pin, and delete controls directly visible to all students.
                    </p>
                  </div>

                  {/* Feature 2 */}
                  <div className="lg:col-span-2 p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-emerald-100/80 hover:border-primary transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center font-black">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Course &amp; Lesson Studio</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Organize theory, revision, and paper class materials into Units and Topics with downloadable PDFs, video tutorials, and past papers.
                    </p>
                  </div>

                  {/* Feature 3 */}
                  <div className="lg:col-span-2 p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-sky-100/80 hover:border-sky-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-sky-50 text-sky-700 flex items-center justify-center font-black">
                      <FileText className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Online Quizzes &amp; Ranking</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Build timed MCQ practice tests with automated mark calculation, answer reviews, and batch leaderboard standings.
                    </p>
                  </div>

                  {/* Feature 4 */}
                  <div className="lg:col-span-2 lg:col-start-2 p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-emerald-100/80 hover:border-emerald-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-black">
                      <CreditCard className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Tuition Fee Reconciliation</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Review student/parent bank deposit slips with 1-click approvals, digital payment receipts, and real-time payment status lists.
                    </p>
                  </div>

                  {/* Feature 5 */}
                  <div className="sm:col-span-2 sm:max-w-md sm:mx-auto w-full lg:col-span-2 lg:max-w-none lg:mx-0 p-5 sm:p-6 rounded-3xl bg-white/95 backdrop-blur-xs border-2 border-purple-100/80 hover:border-purple-600 transition-all space-y-3 shadow-xs hover:shadow-lg">
                    <div className="h-11 w-11 rounded-2xl bg-purple-50 text-purple-700 flex items-center justify-center font-black">
                      <BarChart3 className="h-5 w-5" />
                    </div>
                    <h3 className="font-black text-sm text-foreground">Performance Insights</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Spot students falling behind early with clear charts on assignment completion, quiz averages, and class consistency.
                    </p>
                  </div>
                </div>
              </section>

              {/* CHEERFUL CLOSING CALLOUT & ROLE SWITCHER (GATEWAY DNA) */}
              <section className="text-center pt-6 pb-2 space-y-4">
                <div className="flex items-center justify-center gap-2 text-amber-500 font-black text-xs sm:text-sm tracking-widest">
                  <span>˗ˏˋ</span>
                  <p className="font-extrabold text-sm sm:text-base text-slate-800 tracking-wide">
                    Together for a Smarter Tomorrow
                  </p>
                  <span>ˎˊ˗</span>
                </div>

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => openAuth("signup", "teacher", "drawer")}
                    className="bg-accent-hover hover:bg-[#8d5f10] text-white font-black text-sm py-3 px-8 rounded-full shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer group"
                  >
                    <Sparkles className="h-4 w-4 text-[#fde047]" />
                    <span>Register Tutor Account Now</span>
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>
              </section>
            </div>

            {/* Bottom Dual-Tone Wave Curves */}
            <div className="relative pointer-events-none overflow-hidden leading-none z-0 mt-8">
              <svg
                viewBox="0 0 1440 220"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-20 sm:h-28 lg:h-32"
                preserveAspectRatio="none"
              >
                <path
                  d="M0,60 C320,150 480,20 820,100 C1100,170 1300,70 1440,110 L1440,220 L0,220 Z"
                  fill="#fde047"
                  fillOpacity="0.4"
                />
                <path
                  d="M0,100 C260,180 540,60 880,130 C1160,190 1340,90 1440,130 L1440,220 L0,220 Z"
                  fill="#fbbf24"
                  fillOpacity="0.4"
                />
                <path
                  d="M0,135 C300,70 640,190 980,100 C1220,40 1380,150 1440,120 L1440,220 L0,220 Z"
                  fill="var(--color-secondary)"
                  fillOpacity="0.45"
                />
                <path
                  d="M0,180 C360,140 720,210 1080,165 C1260,145 1380,195 1440,180 L1440,220 L0,220 Z"
                  fill="var(--color-primary-soft)"
                  fillOpacity="1"
                />
              </svg>
            </div>
          </div>
        )
      }

      {/* Footer - only shown on Portal landing pages, matching Gateway footer */}
      {
        portalType !== "gateway" && renderModernFooter(
          false,
          portalType === "student"
            ? "bg-gradient-to-b from-accent-soft to-[#f8edd4] text-slate-700"
            : portalType === "parent"
              ? "bg-gradient-to-b from-[#eef5fc] to-[#dceaf9] text-slate-700"
              : portalType === "staff"
                ? "bg-gradient-to-b from-primary-soft to-primary-soft-border text-slate-700"
                : "bg-slate-50 text-slate-700"
        )
      }

      {/* ========================================================================= */}
      {/* RIGHT-SIDE SLIDE DRAWER ("site ala varanum")                             */}
      {/* ========================================================================= */}
      {
        authMode === "drawer" && (
          <div className="fixed inset-0 z-50 flex justify-end">
            {/* Subtle Dimmed Backdrop */}
            <div
              className="fixed inset-0 bg-slate-950/30 backdrop-blur-[2px] transition-opacity animate-in fade-in duration-200"
              onClick={() => setAuthMode("closed")}
            />

            {/* Right Slide Panel */}
            <div className="relative w-full sm:w-[460px] md:w-[490px] h-full bg-white shadow-2xl z-50 flex flex-col border-l border-primary-soft animate-in slide-in-from-right duration-300 ease-out">
              {/* Drawer Header */}
              <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-b from-background to-white shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-gradient-to-tr from-cyan-400 via-emerald-300 to-amber-300 p-0.5 shadow-2xs shrink-0 ring-1 ring-emerald-500/20">
                    <Image
                      src="/images/tozy_icon.jpg"
                      alt="Tozy - Newtoz Mascot"
                      width={40}
                      height={40}
                      unoptimized
                      className="w-full h-full object-cover rounded-[10px] bg-white"
                    />
                    <span className="absolute -top-1 -right-1 text-[10px]">🪽</span>
                  </div>
                  <div>
                    <h3 className="font-black text-base text-foreground">Newtoz</h3>
                    <p className="text-[10px] uppercase font-bold text-primary">
                      {selectedRole === "parent"
                        ? "Parent & Guardian Desk"
                        : selectedRole === "student"
                          ? "Student Portal"
                          : selectedRole === "admin"
                            ? "Admin Operations"
                            : selectedRole === "super_admin"
                              ? "Super Admin SaaS Console"
                              : "Teacher Portal"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Switch to Full Page button */}
                  <button
                    type="button"
                    onClick={() => setAuthMode("fullpage")}
                    className="p-2 rounded-xl text-slate-500 hover:text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                    title="Open as full dedicated page"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>

                  {/* Close Drawer button */}
                  <button
                    type="button"
                    onClick={() => setAuthMode("closed")}
                    className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Close"
                  >
                    <X className="h-4.5 w-4.5" />
                  </button>
                </div>
              </div>

              {/* Drawer Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {renderAuthContent()}
              </div>

              {/* Drawer Footer */}
              <div className="px-4 sm:px-6 py-3 bg-background border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
                <span className="flex items-center gap-1">
                  <Shield className="h-3.5 w-3.5 text-primary" />
                  <span>Secure Tuition Platform</span>
                </span>
                <button
                  type="button"
                  onClick={() => setAuthMode("fullpage")}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  Expand full page →
                </button>
              </div>
            </div>
          </div>
        )
      }

      {/* Interactive Forgot Password Modal */}
      <ForgotPasswordModal
        isOpen={isForgotModalOpen}
        onClose={() => setIsForgotModalOpen(false)}
        defaultEmail={loginEmail}
        onPasswordResetSuccess={(email) => {
          setLoginEmail(email);
          addToast({
            type: "success",
            title: "Password Updated",
            message: "You can now log in with your new password.",
          });
        }}
      />
    </div >
  );
}

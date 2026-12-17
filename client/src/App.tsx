
import { useCallback, useEffect, useState } from "react";
import "./App.css";
import HeldAccountScreen from "./components/HeldAccountScreen";
import CoreCashbookScreen from "./components/CoreCashbookScreen";
import SavedDailyBookScreen from "./components/SavedDailyBookScreen";
import { getTranslations, type Language } from "./locales";
import {
  REGISTRATION_TERMS_VERSION, REGISTRATION_PRIVACY_VERSION,
  REGISTRATION_TERMS_URL, REGISTRATION_PRIVACY_URL,
} from "./legal/registration-legal";



type Screen =
  | "language"
  | "plan"
  | "checkout"
  | "phone"
  | "login"
  | "otp"
  | "register"
  | "dashboard"
  | "hold";
interface PaidPlan {
  id: string;
  code: string;
  name: string;
  price_lkr: string;
  billing_interval: "MONTHLY" | "YEARLY";
  invoice_limit: number;
  trial_days: number;
}

interface FreeBasicPlanPreview {
  code: "NOTETO_FREE_BASIC";
  name: string;
  priceLkr: "0.00";
  dailyIncomeEntries: 5;
  dailyExpenseEntries: 5;
  invoicesPerCalendarMonth: 5;
  reports: readonly ["MONTHLY"];
  registrationEnabled: false;
  activationAuthorized: false;
  features: Array<{feature:string;label:string;free:boolean;note:string}>;
}
interface AnnualQuotePreview {
  sourcePlanCode:string;
  proposedAnnualPriceLkr:string;
  annualSavingLkr:string;
  coverageCalendarMonths:12;
  invoiceLimitPerCalendarMonth:number;
  priceStatus:"PROPOSED_NOT_ACTIVE";
  checkoutEnabled:false;
  paymentActionAllowed:false;
}
interface PendingCheckout {
  id: string;
  plan_code: string;
  amount_lkr: string;
  status: string;
  expires_at: string | null;
}

interface MemberBusiness {
  id: string;
  name: string;
  status: string;
  current_subscription_id: string | null;
}

type TransactionType = "income" | "expense";
type BusinessType =
  | "sole_proprietor"
  | "private_limited_company"
  | "community_organization";

interface Transaction {
  id: number;
  transaction_type: TransactionType;
  amount: string | number;
  category: string;
  description: string | null;
  transaction_date: string;
}

interface Summary {
  income: number;
  expenses: number;
  balance: number;
}

// The held-account interface is opt-in for private development testing only.
// Server authorization remains authoritative; this flag grants no backend access.
const heldUiEnabled = import.meta.env.DEV &&
  import.meta.env.VITE_NOTETO_HOLD_MODE_UI_ENABLED === "true";
// Private pilot only. Both server-side RBAC/subscription checks and this UI
// guard are required; no production route or customer data is enabled.
const cashbookUiEnabled = import.meta.env.DEV &&
  import.meta.env.VITE_NOTETO_F17_BOOKKEEPING_UI_ENABLED === "true";
// Explicit private pilot switch. Requires backend switch and server auth too.
const savedDailyBookUiEnabled = cashbookUiEnabled && import.meta.env.DEV &&
  import.meta.env.VITE_NOTETO_F17_DAYBOOK_PERSIST_UI_ENABLED === "true";
// Optional annual quotation DISPLAY ONLY. Checkout and activation remain monthly.
const annualPreviewUiEnabled = import.meta.env.DEV &&
  import.meta.env.VITE_NOTETO_ANNUAL_PRICING_PREVIEW_UI_ENABLED === "true";

const languages = [
  { id: "en" as const, name: "English", subtitle: "Continue in English" },
  { id: "ta" as const, name: "தமிழ்", subtitle: "தமிழில் தொடரவும்" },
  { id: "si" as const, name: "සිංහල", subtitle: "සිංහලෙන් ඉදිරියට යන්න" },
];


export default function App() {
  const [language, setLanguage] = useState<Language | null>(() => {
    const stored = localStorage.getItem("noteto-language");
    return stored === "en" || stored === "ta" || stored === "si"
      ? stored
      : null;
  });

  const [screen, setScreen] = useState<Screen>("language");
  const [plans, setPlans] = useState<PaidPlan[]>([]);
  const [freeBasicPreview, setFreeBasicPreview] = useState<FreeBasicPlanPreview | null>(null);
  const [annualQuotes, setAnnualQuotes] = useState<AnnualQuotePreview[]>([]);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string | null>(null);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckout | null>(null);
  const [selectedBusiness, setSelectedBusiness] = useState<MemberBusiness | null>(null);
  const [registrationKey, setRegistrationKey] = useState(() => "register_" + crypto.randomUUID());
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] =
    useState<BusinessType>("sole_proprietor");

  const [currentUser, setCurrentUser] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const [formType, setFormType] = useState<TransactionType | null>(null);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [transactionDate, setTransactionDate] = useState(
    getLocalDate()
  );

  const [summary, setSummary] = useState<Summary>({
    income: 0,
    expenses: 0,
    balance: 0,
  });
  const [transactions, setTransactions] = useState<Transaction[]>([]);


  const t = getTranslations(language ?? "en");


  function changeLanguage(next: Language) {
    setLanguage(next);
    localStorage.setItem("noteto-language", next);
    setMessage("");
  }


  async function apiPost(path: string, body: unknown, extraHeaders: Record<string, string> = {}) {
    const response = await fetch(path, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...extraHeaders
      },
      body: JSON.stringify(body)
    });

    const responseText = await response.text();

    let data: any = {};

    if (responseText.trim()) {
      try {
        data = JSON.parse(responseText);
      } catch {
        throw new Error(
          `Server returned an invalid response (HTTP ${response.status}).`
        );
      }
    }

    if (!response.ok) {
      throw new Error(
        data.message ||
        `Request failed with HTTP ${response.status}.`
      );
    }

    if (!responseText.trim()) {
      throw new Error(
        "The server returned an empty response. Check your backend route."
      );
    }

    return data;
  }


  async function apiGet(path: string) {
    const response = await fetch(path, {
      method: "GET",
      credentials: "include",
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || t.genericError);
    }

    return data;
  }

  async function openPlans() {
    if (!language) {
      setMessage(t.required);
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const response = await apiGet("/api/subscriptions/plans");
      const available = (Array.isArray(response.data) ? response.data : []) as PaidPlan[];
      const eligible=available.filter(plan =>
        plan.billing_interval === "MONTHLY" &&
        plan.trial_days === 0 &&
        Number(plan.price_lkr) > 0
      );
      setPlans(eligible);
      const freeCandidate=response.freeBasicPreview as FreeBasicPlanPreview | undefined;
      setFreeBasicPreview(freeCandidate?.code === "NOTETO_FREE_BASIC" &&
        freeCandidate.priceLkr === "0.00" &&
        freeCandidate.registrationEnabled === false &&
        freeCandidate.activationAuthorized === false
        ? freeCandidate : null);
      setAnnualQuotes([]);
      if(annualPreviewUiEnabled){
        const results=await Promise.all(eligible.map(async plan=>{
          try{
            const response=await apiGet(
              "/api/subscriptions/plans/annual-preview?plan_code="+encodeURIComponent(plan.code)
            );
            const q=response.data as AnnualQuotePreview | undefined;
            if(!q||q.sourcePlanCode!==plan.code||
               q.checkoutEnabled!==false||q.paymentActionAllowed!==false||
               q.priceStatus!=="PROPOSED_NOT_ACTIVE")return null;
            return q;
          }catch{return null;} // Optional preview cannot block monthly registration.
        }));
        setAnnualQuotes(results.filter((q):q is AnnualQuotePreview=>q!==null));
      }
      setScreen("plan");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.genericError);
    } finally {
      setLoading(false);
    }
  }

  async function requestOtp() {
    if (!phone.trim()) {
      setMessage(t.required);
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const data = await apiPost("/api/auth/request-otp", {
        phone_number: phone.trim(),
      });

      setMessage(data.message || "");
      setOtp("");
      setScreen("otp");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.genericError);
    } finally {
      setLoading(false);
    }
  }

  async function verifyOtp() {
    if (!/^\d{6}$/.test(otp.trim())) {
      setMessage("Please enter the six-digit OTP.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const data = await apiPost("/api/auth/verify-otp", {
        phone_number: phone.trim(),
        otp: otp.trim(),
      });

      if (data.registration_required) {
        setPhoneVerified(true);
        if (!selectedPlanCode) {
          await openPlans();
        } else {
          setScreen("register");
          setMessage("");
        }
      } else {
        setCurrentUser(data.user?.full_name || phone);
        const businesses = await apiGet("/api/business/mine");
        const list = (Array.isArray(businesses.data) ? businesses.data : []) as MemberBusiness[];
        const active = list.find(b =>
          b.status === "ACTIVE" && b.current_subscription_id !== null
        );
        const selected = active ?? list.find(b => b.status === "PENDING") ?? null;
        setSelectedBusiness(selected);
        setPendingCheckout(null);

        if (active && (heldUiEnabled || cashbookUiEnabled)) {
          // Never infer HOLD/FULL from cached business fields or the browser.
          // Fail closed if the server cannot confirm the current access mode.
          try {
            const access = await apiGet(
              "/api/hold-history/businesses/" + encodeURIComponent(active.id) + "/access"
            );
            if (access.mode === "HOLD") {
              setScreen(heldUiEnabled ? "hold" : "checkout");
              setMessage(heldUiEnabled ? "" : "Your subscription is on hold; new income and expenses are unavailable.");
            } else if (access.mode === "FULL") {
              setScreen("dashboard");
              setMessage("");
            } else {
              setScreen("checkout");
              setMessage("Subscription access requires review. No transactions are available.");
            }
          } catch {
            setScreen("checkout");
            setMessage("Could not verify subscription access. Please sign in again later.");
          }
        } else {
          setScreen(active ? "dashboard" : "checkout");
          if (!active) {
            setMessage(selected
              ? "Your business is pending payment confirmation. Bank checkout is not yet available in private testing."
              : "No active business is linked to this account.");
          }
        }
      }

    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : t.genericError;

      setMessage(errorMessage);

      if (
        /already registered|already exists|phone number.*registered|mobile number.*registered/i.test(
          errorMessage
        )
      ) {
        setScreen("login");
      }
    } finally {
      setLoading(false);
    }

  }

  async function register() {
    if (!fullName.trim() || !email.trim() || !businessName.trim() || !language || !selectedPlanCode) {
      setMessage(t.required);
      return;
    }

    if (!termsAccepted || !privacyAcknowledged) {
      setMessage(t.legalRequired);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail.length > 191 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setMessage(t.invalidEmail);
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const data = await apiPost("/api/auth/register-checkout", {
        full_name: fullName.trim(),
        email: normalizedEmail,
        business_name: businessName.trim(),
        business_type: businessType,
        preferred_language: language,
        plan_code: selectedPlanCode,
        terms_accepted: termsAccepted,
        privacy_acknowledged: privacyAcknowledged,
        terms_version: REGISTRATION_TERMS_VERSION,
        privacy_version: REGISTRATION_PRIVACY_VERSION,
      }, {
        "Idempotency-Key": registrationKey
      });

      setCurrentUser(data.user?.full_name || fullName.trim());
      setPendingCheckout(data.checkout as PendingCheckout);
      setSelectedBusiness({
        id: data.business.id,
        name: businessName.trim(),
        status: "PENDING",
        current_subscription_id: null
      });
      setScreen("checkout");
      setMessage("Your account is created but not activated. Payment verification must complete before bookkeeping access.");
      setRegistrationKey("register_" + crypto.randomUUID());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.genericError);
    } finally {
      setLoading(false);
    }
  }


  const loadDashboard = useCallback(async () => {
    try {
      const [summaryData, transactionData] = await Promise.all([
        apiGet("/api/transactions/summary"),
        apiGet("/api/transactions"),
      ]);

      // Support either naming convention returned by the backend.
      const result = summaryData.summary ?? summaryData;

      setSummary({
        income: Number(result.income ?? result.todayIncome ?? 0),
        expenses: Number(result.expenses ?? result.todayExpenses ?? 0),
        balance: Number(result.balance ?? result.netBalance ?? 0),
      });

      const items = Array.isArray(transactionData)
        ? transactionData
        : transactionData.transactions;

      setTransactions(Array.isArray(items) ? items : []);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : t.genericError
      );
    }
  }, [language]);




  useEffect(() => {
    // F.17.6d never loads the legacy cash-only dashboard into the canonical
    // cash/bank view; new reporting is exclusively from the protected API.
    if (screen === "dashboard" && !savedDailyBookUiEnabled) {
      void loadDashboard();
    }
  }, [screen, loadDashboard]);

  function openTransactionForm(type: TransactionType) {
    setFormType(type);
    setAmount("");
    setDescription("");
    setTransactionDate(getLocalDate());
    setCategory(type === "income" ? "Sales" : "Supplies");
    setMessage("");
  }

  async function saveTransaction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!formType || !amount || !category || !transactionDate) {
      setMessage(t.required);
      return;
    }

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setMessage("Enter an amount greater than zero.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      await apiPost("/api/transactions", {
        transaction_type: formType,
        amount: numericAmount,
        category,
        description: description.trim() || null,
        transaction_date: transactionDate,
      });

      setFormType(null);
      setMessage(t.saved);
      await loadDashboard();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.genericError);
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    try {
      await apiPost("/api/auth/logout", {});
    } catch {
      // Clear the local screen even if the server is unavailable.
    }

    setPhone("");
    setOtp("");
    setSelectedPlanCode(null);
    setPhoneVerified(false);
    setPendingCheckout(null);
    setSelectedBusiness(null);
    setRegistrationKey("register_" + crypto.randomUUID());
    setFullName("");
    setEmail("");
    setTermsAccepted(false);
    setPrivacyAcknowledged(false);
    setBusinessName("");
    setCurrentUser("");
    setTransactions([]);
    setSummary({ income: 0, expenses: 0, balance: 0 });
    setFormType(null);
    setMessage("");
    setScreen("language");
  }

  const money = (value: number | string) =>
    new Intl.NumberFormat("en-LK", {
      style: "currency",
      currency: "LKR",
      maximumFractionDigits: 2,
    }).format(Number(value) || 0);






  const translateCategory = (value: string): string => {
    const tamil: Record<string, string> = {
      Sales: "விற்பனை",
      Services: "சேவைகள்",
      "Other income": "பிற வருமானம்",
      Rent: "வாடகை",
      Utilities: "மின்சாரம் மற்றும் தண்ணீர்",
      Supplies: "பொருட்கள்",
      Transport: "போக்குவரத்து",
      Salaries: "சம்பளம்",
      "Other expense": "பிற செலவு",
    };

    const sinhala: Record<string, string> = {
      Sales: "විකුණුම්",
      Services: "සේවා",
      "Other income": "වෙනත් ආදායම්",
      Rent: "කුලිය",
      Utilities: "විදුලිය සහ ජලය",
      Supplies: "සැපයුම්",
      Transport: "ප්‍රවාහනය",
      Salaries: "වැටුප්",
      "Other expense": "වෙනත් වියදම්",
    };

    if (language === "ta") {
      return tamil[value] ?? value;
    }

    if (language === "si") {
      return sinhala[value] ?? value;
    }

    return value;
  };

  const formatTransactionDate = (value: string): string => {
    if (!value) return "";

    // Use the calendar date returned by the API.
    const datePart = value.slice(0, 10);
    const parts = datePart.split("-").map(Number);

    if (
      parts.length !== 3 ||
      parts.some((part) => !Number.isFinite(part)) ||
      parts[0] < 1 ||
      parts[1] < 1 ||
      parts[1] > 12 ||
      parts[2] < 1 ||
      parts[2] > 31
    ) {
      return value;
    }

    const date = new Date(parts[0], parts[1] - 1, parts[2]);

    const locale =
      language === "ta"
        ? "ta-LK"
        : language === "si"
          ? "si-LK"
          : "en-LK";

    return new Intl.DateTimeFormat(locale, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  };


  function getLocalDate(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }


  return (
    <main className="welcome-page">
      <section className="welcome-card">
        <div className="brand-mark">N</div>
        <h1 className="brand-name">noteto</h1>
        <p className="tagline">{t.tagline}</p>

        {screen === "language" && (
          <>
            <h2 className="screen-title">{t.choose}</h2>

            <div className="language-list">
              {languages.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`language-option ${language === item.id ? "selected" : ""
                    }`}
                  onClick={() => changeLanguage(item.id)}
                  aria-pressed={language === item.id}
                >
                  <span className="language-name">{item.name}</span>
                  <span className="language-subtitle">{item.subtitle}</span>
                  {language === item.id && (
                    <span className="selection-mark">✓</span>
                  )}
                </button>
              ))}
            </div>

            <button className="primary-button" disabled={!language || loading}
              onClick={() => void openPlans()}
            >
              {t.register}
            </button>



            <button
              type="button"
              className="secondary-button"
              disabled={loading}
              onClick={() => {
                setMessage("");
                setScreen("login");
              }}
            >
              {t.login}
            </button>


          </>
        )}

        {screen === "plan" && (
          <>
            <h2 className="screen-title">Choose your Noteto plan</h2>
            <p>Pricing is shown before registration. Only paid, non-trial plans can currently be tested.</p>
            {freeBasicPreview && (
              <section className="registration-legal" aria-label="Noteto Free Basic package">
                <h3>{freeBasicPreview.name} — LKR 0 / month</h3>
                <p>Permanent free package with limited everyday bookkeeping.</p>
                <p><strong>5 income entries per day</strong> · <strong>5 expense entries per day</strong> ·
                  <strong> 5 invoices per calendar month</strong> · Monthly reports only.</p>
                <ul>
                  {freeBasicPreview.features.filter(item => !item.free).map(item => (
                    <li key={item.feature}>
                      <span aria-label="Locked feature">🔒</span> {item.label}
                      {" — "}{item.note}
                    </li>
                  ))}
                </ul>
                <p><strong>Free registration is not yet enabled.</strong> The dedicated no-payment
                  registration and server-side quota enforcement are being developed.
                  You can preview paid features here, but they remain locked on Free Basic.</p>
                <button type="button" className="secondary-button" disabled>
                  Free Basic registration — coming soon
                </button>
              </section>
            )}
            {plans.length === 0 ? (
              <p>No eligible paid plans are configured yet. Registration is unavailable.</p>
            ) : (
              <div className="language-list">
                {plans.map(plan => (
                  <button
                    key={plan.id}
                    type="button"
                    className="language-option"
                    disabled={loading}
                    onClick={() => {
                      setSelectedPlanCode(plan.code);
                      setScreen(phoneVerified ? "register" : "phone");
                      setMessage("");
                    }}
                  >
                    <span className="language-name">{plan.name}</span>
                    <span className="language-subtitle">
                      {money(plan.price_lkr)} / month · {plan.invoice_limit} invoices
                    </span>
                  </button>
                ))}
              </div>
            )}
            {annualPreviewUiEnabled&&annualQuotes.length>0&&
              <section aria-label="Proposed annual payment discount"
                className="registration-legal">
                <h3>Annual prepaid discount — preview only</h3>
                <p>Pay for 10 months and receive 12 months of access.
                  This option is NOT yet available for checkout.</p>
                {annualQuotes.map(quote=><p key={quote.sourcePlanCode}>
                  <strong>{quote.sourcePlanCode}:</strong>{" "}
                  {money(quote.proposedAnnualPriceLkr)} for 12 months,
                  saving {money(quote.annualSavingLkr)} compared with monthly payments.
                  The allowance remains {quote.invoiceLimitPerCalendarMonth} invoices
                  per calendar month, not one annual invoice pool.
                </p>)}
                <p>Three-month introductory trial eligibility remains separately reviewed.
                  Annual payment cannot currently be collected or activate a subscription.</p>
              </section>}
            <p>Free-trial promotions and real payments are not enabled in this development flow.</p>
            <button className="text-button" type="button" onClick={() => setScreen("language")}>
              {t.back}
            </button>
          </>
        )}

        {screen === "phone" && (
          <>
            <h2 className="screen-title">{t.phoneTitle}</h2>
            <p>{t.phoneHelp}</p>

            <label className="field-label" htmlFor="phone">
              {t.phoneLabel}
            </label>
            <input
              id="phone"
              type="tel"
              autoComplete="tel"
              placeholder="+94771234567"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />

            <button
              className="primary-button"
              disabled={loading}
              onClick={requestOtp}
            >
              {loading ? t.loading : t.sendOtp}
            </button>

            <button
              className="text-button"
              onClick={() => setScreen("plan")}
            >
              {t.back}
            </button>
          </>
        )}




        {screen === "login" && t && (
          <>
            <h2 className="screen-title">{t.loginTitle}</h2>
            <p>{t.registeredPhoneHelp}</p>

            <label className="field-label" htmlFor="loginPhone">
              {t.mobileNumber}
            </label>

            <input
              id="loginPhone"
              type="tel"
              autoComplete="tel"
              placeholder="+94771234567"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />

            <button
              type="button"
              className="primary-button"
              disabled={loading}
              onClick={requestOtp}
            >
              {loading ? "Please wait..." : t.login}
            </button>

            <button
              type="button"
              className="text-button"
              onClick={() => {
                setMessage("");
                setScreen("phone");
              }}
            >
              {t.createAccount}
            </button>

            <button
              type="button"
              className="text-button"
              onClick={() => setScreen("language")}
            >
              {t.back}
            </button>
          </>
        )}












        {screen === "otp" && (
          <>
            <h2 className="screen-title">{t.otpTitle}</h2>
            <p>{t.otpHelp}</p>
            <p className="phone-display">{phone}</p>

            <label className="field-label" htmlFor="otp">
              OTP
            </label>
            <input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              value={otp}
              onChange={(event) =>
                setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
            />

            <button
              className="primary-button"
              disabled={loading}
              onClick={verifyOtp}
            >
              {loading ? t.loading : t.verify}
            </button>

            <button
              className="text-button"
              disabled={loading}
              onClick={requestOtp}
            >
              Resend OTP
            </button>

            <button
              className="text-button"
              onClick={() => setScreen("phone")}
            >
              {t.changePhone}
            </button>
          </>
        )}

        {screen === "register" && (
          <>
            <h2 className="screen-title">{t.registerTitle}</h2>
            <p className="phone-display">{phone}</p>

            <label className="field-label" htmlFor="fullName">
              {t.fullName}
            </label>
            <input
              id="fullName"
              autoComplete="name"
              maxLength={150}
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />

            <label className="field-label" htmlFor="registrationEmail">
              {t.emailLabel} *
            </label>
            <input
              id="registrationEmail"
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={191}
              required
              aria-required="true"
              placeholder="owner@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />

            <label className="field-label" htmlFor="businessName">
              {t.businessName}
            </label>
            <input
              id="businessName"
              maxLength={150}
              value={businessName}
              onChange={(event) => setBusinessName(event.target.value)}
            />

            <label className="field-label" htmlFor="businessType">
              {t.businessType}
            </label>
            <select
              id="businessType"
              value={businessType}
              onChange={(event) =>
                setBusinessType(event.target.value as BusinessType)
              }
            >
              <option value="sole_proprietor">{t.sole}</option>
              <option value="private_limited_company">{t.company}</option>
              <option value="community_organization">{t.community}</option>
            </select>

            <section className="registration-legal" aria-labelledby="registration-legal-title">
              <h3 id="registration-legal-title">{t.legalTitle}</h3>
              <p>{t.legalDescription}</p>
              <p className="legal-plan-summary">
                {t.legalPlanLabel}: {plans.find(p => p.code === selectedPlanCode)?.name ?? selectedPlanCode}
                {" — "}{money(plans.find(p => p.code === selectedPlanCode)?.price_lkr ?? 0)}
              </p>
              <p className="legal-doc-links">
                <a href={REGISTRATION_TERMS_URL} target="_blank" rel="noopener noreferrer">{t.termsLink}</a>
                {" · "}
                <a href={REGISTRATION_PRIVACY_URL} target="_blank" rel="noopener noreferrer">{t.privacyLink}</a>
              </p>
              <label className="legal-check">
                <input type="checkbox" checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)} />
                <span>{t.acceptTerms}</span>
              </label>
              <label className="legal-check">
                <input type="checkbox" checked={privacyAcknowledged} onChange={event => setPrivacyAcknowledged(event.target.checked)} />
                <span>{t.acknowledgePrivacy}</span>
              </label>
              <p className="legal-review-warning">{t.legalDraftNotice}</p>
            </section>

            <button
              className="primary-button"
              disabled={loading || !termsAccepted || !privacyAcknowledged}
              onClick={register}
            >
              {loading ? t.loading : t.create}
            </button>



            <button
              type="button"
              className="secondary-button"
              disabled={loading}
              onClick={() => {
                setMessage("");
                setScreen("login");
              }}
            >
              {t.loginRegister}
            </button>

            <button
              type="button"
              className="text-button"
              disabled={loading}
              onClick={() => {
                setMessage("");
                setScreen("phone");
              }}
            >
              {t.back}
            </button>




          </>
        )}

        {screen === "checkout" && (
          <>
            <h2 className="screen-title">Business activation pending</h2>
            <p className="phone-display">{selectedBusiness?.name ?? currentUser}</p>
            <p>Your account is not yet activated. Please do not record business transactions until payment is verified.</p>
            {pendingCheckout && (
              <>
                <p>Plan: <strong>{pendingCheckout.plan_code}</strong></p>
                <p>Checkout amount: <strong>{money(pendingCheckout.amount_lkr)}</strong></p>
                <p>Status: <strong>{pendingCheckout.status}</strong></p>
              </>
            )}
            <p>Bank payment checkout and free-trial redemption are not available in this private-testing build. No payment has been collected.</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => void logout()}
            >
              {t.logout}
            </button>
          </>
        )}

        {screen === "hold" && heldUiEnabled && selectedBusiness && (
          <HeldAccountScreen
            key={selectedBusiness.id}
            businessId={selectedBusiness.id}
            businessName={selectedBusiness.name}
            language={language ?? "en"}
            onLogout={() => void logout()}
          />
        )}

        {screen === "dashboard" && cashbookUiEnabled && !savedDailyBookUiEnabled && selectedBusiness && (
          <CoreCashbookScreen
            key={selectedBusiness.id}
            businessId={selectedBusiness.id}
            businessName={selectedBusiness.name}
            language={language ?? "en"}
            onLogout={() => void logout()}
          />
        )}

        {screen === "dashboard" && savedDailyBookUiEnabled && selectedBusiness && (
          <SavedDailyBookScreen
            key={selectedBusiness.id}
            businessId={selectedBusiness.id}
            businessName={selectedBusiness.name}
            language={language ?? "en"}
            onLogout={() => void logout()}
          />
        )}

        {screen === "dashboard" && !cashbookUiEnabled && (
          <>
            <h2 className="screen-title">{t.dashboard}</h2>
            <p>{t.welcome}</p>
            <p className="phone-display">{currentUser}</p>

            {formType ? (
              <form className="transaction-form" onSubmit={saveTransaction}>
                <h3>
                  {formType === "income" ? t.income : t.expense}
                </h3>

                <label className="field-label" htmlFor="amount">
                  {t.amount}
                </label>
                <input
                  id="amount"
                  type="number"
                  min="0.01"
                  max="9999999999.99"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />

                <label className="field-label" htmlFor="category">
                  {t.category}
                </label>
                <select
                  id="category"
                  required
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {formType === "income" ? (
                    <>
                      <option value="Sales">{t.sales}</option>
                      <option value="Services">{t.services}</option>
                      <option value="Other income">{t.otherIncome}</option>
                    </>
                  ) : (
                    <>
                      <option value="Rent">{t.rent}</option>
                      <option value="Utilities">{t.utilities}</option>
                      <option value="Supplies">{t.supplies}</option>
                      <option value="Transport">{t.transport}</option>
                      <option value="Salaries">{t.salaries}</option>
                      <option value="Other expense">{t.otherExpense}</option>
                    </>
                  )}
                </select>

                <label className="field-label" htmlFor="transactionDate">
                  {t.date}
                </label>
                <input
                  id="transactionDate"
                  type="date"
                  required
                  value={transactionDate}
                  onChange={(event) => setTransactionDate(event.target.value)}
                />

                <label className="field-label" htmlFor="description">
                  {t.description}
                </label>
                <input
                  id="description"
                  maxLength={255}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />

                <button
                  className="primary-button"
                  type="submit"
                  disabled={loading}
                >
                  {loading ? t.loading : t.save}
                </button>

                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    setFormType(null);
                    setMessage("");
                  }}
                >
                  {t.cancel}
                </button>
              </form>
            ) : (
              <>
                <div className="summary-grid">
                  <article className="summary-card income-card">
                    <span>{t.todayIncome}</span>
                    <strong>{money(summary.income)}</strong>
                  </article>

                  <article className="summary-card expense-card">
                    <span>{t.todayExpense}</span>
                    <strong>{money(summary.expenses)}</strong>
                  </article>

                  <article className="summary-card balance-card">
                    <span>{t.balance}</span>
                    <strong>{money(summary.balance)}</strong>
                  </article>
                </div>

                <div className="first-actions">
                  <button
                    className="primary-button"
                    onClick={() => openTransactionForm("income")}
                  >
                    + {t.income}
                  </button>

                  <button
                    className="secondary-button"
                    onClick={() => openTransactionForm("expense")}
                  >
                    − {t.expense}
                  </button>
                </div>

                <section className="transaction-history">
                  <h3>{t.history}</h3>

                  {transactions.length === 0 ? (
                    <p>{t.noTransactions}</p>
                  ) : (
                    <div className="transaction-list">
                      {transactions.map((item) => (
                        <article className="transaction-item" key={item.id}>
                          <div>
                            <strong>{translateCategory(item.category)}</strong>

                            {item.description && <p>{item.description}</p>}

                            <small>
                              {formatTransactionDate(item.transaction_date)}
                            </small>
                          </div>

                          <strong
                            className={
                              item.transaction_type === "income"
                                ? "income-text"
                                : "expense-text"
                            }
                          >
                            {item.transaction_type === "income" ? "+" : "−"}
                            {money(item.amount)}
                          </strong>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}


            <div className="dashboard-footer-actions">
              <button
                className="text-button"
                onClick={loadDashboard}
                disabled={loading}
              >
                {t.refresh}
              </button>

              <button
                className="text-button"
                onClick={logout}
                disabled={loading}
              >
                {t.logout}
              </button>
            </div>

          </>
        )}

        {message && (
          <p className="status-message" role="status">
            {message}
          </p>
        )}

        {screen !== "language" && (
          <div className="language-switcher">
            {languages.map((item) => (
              <button
                key={item.id}
                type="button"
                className={language === item.id ? "active-language" : ""}
                onClick={() => changeLanguage(item.id)}
              >
                {item.name}
              </button>
            ))}
          </div>
        )}
      </section>
    </main>
  );






}



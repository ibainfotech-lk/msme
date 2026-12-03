import type {Language} from "../locales";
import type {AccountingCode} from "./daily-book-reports";

/** Readable labels only. Codes remain stable in the calculation engine. */
const names:Record<Language,Record<AccountingCode,string>>={
  en:{
    UNCLASSIFIED:"Unclassified — review",
    SALES_INCOME:"Sales income",
    SERVICE_INCOME:"Service income",
    OTHER_OPERATING_INCOME:"Other operating income",
    WAGES_EXPENSE:"Wages expense (check advances)",
    RENT_EXPENSE:"Rent expense",
    UTILITIES_EXPENSE:"Utilities expense",
    OPERATING_SUPPLIES_EXPENSE:"Operating supplies consumed",
    OTHER_OPERATING_EXPENSE:"Other operating expense",
    OWNER_CAPITAL:"Owner capital contribution",
    OWNER_DRAWING:"Owner drawings",
    LOAN_RECEIPT:"Loan principal received",
    LOAN_PRINCIPAL_REPAYMENT:"Loan principal repayment",
    ASSET_PURCHASE:"Equipment or asset purchase",
    GRANT_NEEDS_REVIEW:"Grant — conditions need review",
    STAFF_ADVANCE_PAYMENT:"Staff advance paid",
    STAFF_ADVANCE_RECOVERY:"Staff advance recovered",
    TRANSFER:"Cash / bank internal transfer",
  },
  ta:{
    UNCLASSIFIED:"வகைப்படுத்தப்படவில்லை — மீளாய்வு",
    SALES_INCOME:"விற்பனை வரவு",
    SERVICE_INCOME:"சேவை வரவு",
    OTHER_OPERATING_INCOME:"இதர வணிக வரவு",
    WAGES_EXPENSE:"ஊதியச் செலவு (முன்பணம் சரிபார்)",
    RENT_EXPENSE:"வாடகைச் செலவு",
    UTILITIES_EXPENSE:"மின்சாரம் / நீர் செலவு",
    OPERATING_SUPPLIES_EXPENSE:"பயன்படுத்திய வணிகப் பொருட் செலவு",
    OTHER_OPERATING_EXPENSE:"இதர வணிகச் செலவு",
    OWNER_CAPITAL:"உரிமையாளர் முதலீடு",
    OWNER_DRAWING:"உரிமையாளர் எடுத்த பணம்",
    LOAN_RECEIPT:"கடன் முதற்தொகை பெற்றது",
    LOAN_PRINCIPAL_REPAYMENT:"கடன் முதற்தொகை திருப்பியது",
    ASSET_PURCHASE:"இயந்திரம் / நிலையான சொத்து கொள்முதல்",
    GRANT_NEEDS_REVIEW:"மானியம் — நிபந்தனைகள் சரிபார்",
    STAFF_ADVANCE_PAYMENT:"ஊழியருக்கு முன்பணம் வழங்கியது",
    STAFF_ADVANCE_RECOVERY:"ஊழியர் முன்பணம் மீட்டது",
    TRANSFER:"காசு / வங்கி உள்ளக மாற்றம்",
  },
  si:{
    UNCLASSIFIED:"වර්ගීකරණය කර නැත — සමාලෝචනය",
    SALES_INCOME:"විකුණුම් ලැබීම්",
    SERVICE_INCOME:"සේවා ලැබීම්",
    OTHER_OPERATING_INCOME:"වෙනත් ව්‍යාපාර ලැබීම්",
    WAGES_EXPENSE:"වැටුප් වියදම (අත්තිකාරම් පරීක්ෂා කරන්න)",
    RENT_EXPENSE:"කුලී වියදම",
    UTILITIES_EXPENSE:"විදුලි / ජල වියදම",
    OPERATING_SUPPLIES_EXPENSE:"භාවිත කළ ව්‍යාපාර සැපයුම්",
    OTHER_OPERATING_EXPENSE:"වෙනත් ව්‍යාපාර වියදම",
    OWNER_CAPITAL:"හිමිකරුගේ මුල්‍ය දායකත්වය",
    OWNER_DRAWING:"හිමිකරු ඉවත් කළ මුදල්",
    LOAN_RECEIPT:"ණය මුල් මුදල ලැබීම",
    LOAN_PRINCIPAL_REPAYMENT:"ණය මුල් මුදල ආපසු ගෙවීම",
    ASSET_PURCHASE:"යන්ත්‍ර / ස්ථාවර වත්කම් මිලදී ගැනීම",
    GRANT_NEEDS_REVIEW:"ප්‍රදානය — කොන්දේසි පරීක්ෂා කරන්න",
    STAFF_ADVANCE_PAYMENT:"සේවක අත්තිකාරම් ගෙවීම",
    STAFF_ADVANCE_RECOVERY:"සේවක අත්තිකාරම් අයකරගැනීම",
    TRANSFER:"මුදල් / බැංකු අභ්‍යන්තර මාරුව",
  }
};
export function accountingCodeLabel(code:AccountingCode,language:Language):string{
  return names[language][code];
}

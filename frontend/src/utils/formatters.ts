const DOC_KEY_LABELS: Record<string, string> = {
  AUTO: 'Auto-Detect',
  IDENTITY_PROOF: 'Aadhaar / ID Proof',
  INCOME_CERTIFICATE: 'Income Certificate',
  INCOME_PROOF: 'Income Proof',
  SALARY_SLIP: 'Salary Slip',
  DOMICILE_CERTIFICATE: 'Domicile Certificate',
  RESIDENCY_PROOF: 'Residency Proof',
  ADDRESS_PROOF: 'Address Proof',
  AGE_PROOF: 'Age / Birth Proof',
  OTHER: 'Custom Document',
};

/** Strips repetitive "(Synthetic Demo)" tags from scheme titles for cleaner scannability. */
export function cleanSchemeTitle(name: string): string {
  return name.replace(/\s*\(Synthetic Demo\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** Formats internal document requirement keys (e.g., INCOME_CERTIFICATE) into citizen-facing labels. */
export function formatDocKey(docKey: string): string {
  const normalized = docKey.trim().toUpperCase();
  if (DOC_KEY_LABELS[normalized]) {
    return DOC_KEY_LABELS[normalized];
  }
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

/** Formats multiple requirement keys into a concise comma-separated summary. */
export function formatDocList(keys: string[], maxVisible = 2): string {
  if (!keys.length) return 'No documents required';
  const labels = keys.map(formatDocKey);
  if (labels.length <= maxVisible) return labels.join(', ');
  return `${labels.slice(0, maxVisible).join(', ')} +${labels.length - maxVisible} more`;
}

export const DOC_TYPE_OPTIONS = [
  { value: 'AUTO', label: 'Auto-Detect Document Type (Recommended)' },
  { value: 'IDENTITY_PROOF', label: 'Aadhaar / Identity Proof' },
  { value: 'INCOME_CERTIFICATE', label: 'Income Certificate' },
  { value: 'INCOME_PROOF', label: 'Income / Salary Proof' },
  { value: 'SALARY_SLIP', label: 'Salary Slip (Supports Income Cert)' },
  { value: 'DOMICILE_CERTIFICATE', label: 'Domicile Certificate' },
  { value: 'RESIDENCY_PROOF', label: 'Residency Proof (Supports Domicile)' },
  { value: 'ADDRESS_PROOF', label: 'Address Proof / Utility Bill' },
  { value: 'AGE_PROOF', label: 'Age / Birth Proof' },
  { value: 'OTHER', label: 'Other Document (Custom Name)' },
];

const FIELD_KEY_LABELS: Record<string, string> = {
  full_name: 'Full Name',
  person_name: 'Full Name',
  date_of_birth: 'Date of Birth',
  gender: 'Gender',
  annual_income_inr: 'Annual Household Income (INR)',
  state: 'State',
  district: 'District',
  address_line: 'Residential Address',
  address: 'Residential Address',
  pincode: 'Pincode',
  residency_years: 'Years of State Residency',
  issue_date: 'Issue Date',
  expiry_date: 'Expiry Date',
};

/** Humanizes applicant profile/form field keys into clean display labels. */
export function formatFieldLabel(fieldKey: string): string {
  const normalized = fieldKey.trim().toLowerCase();
  if (FIELD_KEY_LABELS[normalized]) {
    return FIELD_KEY_LABELS[normalized];
  }
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Humanizes backend OCR processing status strings cleanly. */
export function formatProcessingStatus(status: string): string {
  if (status === 'COMPLETED' || status === 'OCR_COMPLETED') return 'Scan Ready';
  if (status === 'AI_FAILED') return 'Manual Check';
  if (status === 'PENDING' || status === 'PROCESSING') return 'Extracting';
  if (status === 'FAILED') return 'Needs Retry';
  return status;
}

const SLUG_LABELS: Record<string, string> = {
  'income-certificate': 'Income Certificate',
  'domicile-certificate': 'Domicile Certificate',
  'ews-eligibility-certificate': 'EWS Eligibility Certificate',
  'municipal-trade-licence': 'Municipal Trade Licence Renewal',
  'building-renovation-permit': 'Residential Building Renovation Permit',
  'public-record-dob-update': 'Public Record DOB & Age Verification Update',
};

/** Humanizes rule labels/reasons containing internal UPPER_SNAKE_CASE keys, field_keys, slugs, or demo tags. */
export function formatRuleLabel(text: string): string {
  let out = cleanSchemeTitle(text);
  for (const [slug, title] of Object.entries(SLUG_LABELS)) {
    out = out.replaceAll(slug, title);
  }
  out = out.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (token) => formatDocKey(token));
  out = out.replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (token) => formatFieldLabel(token));
  return out;
}

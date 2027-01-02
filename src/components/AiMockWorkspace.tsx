'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Sparkles,
  Loader2,
  BookOpen,
  Upload,
  FileText,
  X,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { COLLEGES, CATEGORIES, GENDERS } from '@/lib/data';
import {
  AI_SAMPLE_QUESTIONS,
  detectContactPatterns,
  formatAiDropdownLabel,
  GOOGLE_GEMINI_TERMS_URL,
  GOOGLE_PRIVACY_POLICY_URL,
  VOYAGE_PRIVACY_POLICY_URL,
  VOYAGE_TERMS_URL,
} from '@/lib/privacy';
import { extractApiErrorMessage } from '@/lib/api-error-client';

type RetrievalMode = 'hybrid' | 'vector' | 'fts' | 'sampled' | 'none';

interface QuestionDetail {
  question: string;
  whyAsked: string;
  sourceIds: string[];
}

interface RetrievalSource {
  id: string;
  transcriptId: string;
  collegeId: string;
  collegeName: string;
  year: number | null;
  snippet: string;
}

interface AiMockWorkspaceProps {
  fixedCollegeId?: string;
}

export default function AiMockWorkspace({ fixedCollegeId }: AiMockWorkspaceProps) {
  const fixedCollege = fixedCollegeId
    ? COLLEGES.find((c) => c.id === fixedCollegeId) ?? null
    : null;

  const [formData, setFormData] = useState({
    collegeId: fixedCollegeId || '',
    category: '',
    gradField: '',
    gender: '',
    workEx: '',
    companyName: '',
    location: '',
    familyBackground: '',
    catPercentile: '',
    stream: '',
    ugCollege: '',
    academicScores: '',
    sop: '',
  });

  const [cvFileName, setCvFileName] = useState('');
  const [cvText, setCvText] = useState('');
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState('');
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [questionDetails, setQuestionDetails] = useState<QuestionDetail[]>([]);
  const [sources, setSources] = useState<RetrievalSource[]>([]);
  const [meta, setMeta] = useState<{
    limitReached?: boolean;
    fallback?: boolean;
    groundedInPastTranscripts?: boolean;
    contextQuestionCount?: number;
    retrievalMode?: RetrievalMode;
  } | null>(null);
  const [error, setError] = useState('');

  const contactWarning = useMemo(
    () =>
      detectContactPatterns(
        [formData.sop, cvText, formData.familyBackground, formData.companyName].join('\n')
      ),
    [formData.sop, cvText, formData.familyBackground, formData.companyName]
  );

  if (fixedCollegeId && !fixedCollege) {
    return <div style={{ padding: '2rem', textAlign: 'center' }}>College not found</div>;
  }

  const activeCollege = fixedCollege || COLLEGES.find((c) => c.id === formData.collegeId) || null;

  const handleChange = (
    e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCvFileName(file.name);
    const reader = new FileReader();

    if (
      file.type === 'text/plain' ||
      file.name.endsWith('.txt') ||
      file.name.endsWith('.md')
    ) {
      reader.onload = (event) => {
        setCvText((event.target?.result as string) || '');
      };
      reader.readAsText(file);
    } else {
      reader.onload = (event) => {
        const buffer = event.target?.result as ArrayBuffer;
        const decoder = new TextDecoder('utf-8');
        const text = decoder.decode(buffer);
        const printableText = text
          .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        setCvText(printableText.length > 30 ? printableText : `Resume File: ${file.name}`);
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setConsentError('');
    setQuestions([]);
    setQuestionDetails([]);
    setSources([]);
    setMeta(null);

    if (!consent) {
      setConsentError(
        'Please tick the consent box confirming you understand your inputs may be sent to Voyage AI and Google Gemini.'
      );
      return;
    }

    if (!activeCollege) {
      setError('Please select a valid college or admission route.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/ai-predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          collegeId: activeCollege.id,
          targetCollege: activeCollege.name,
          cvText,
          consent,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          extractApiErrorMessage(data, 'Failed to generate mock questions. Please try again.')
        );
      }

      if (Array.isArray(data.questions)) {
        setQuestions(data.questions);
        setQuestionDetails(Array.isArray(data.questionDetails) ? data.questionDetails : []);
        setSources(Array.isArray(data.sources) ? data.sources : []);
        setMeta({
          limitReached: Boolean(data.limitReached),
          fallback: Boolean(data.fallback),
          groundedInPastTranscripts: Boolean(data.groundedInPastTranscripts),
          contextQuestionCount: Number(data.contextQuestionCount || 0),
          retrievalMode:
            typeof data.retrievalMode === 'string'
              ? (data.retrievalMode as RetrievalMode)
              : undefined,
        });
      } else {
        throw new Error('Invalid response format');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '820px', margin: '0 auto', padding: '3rem 1.5rem 4rem', width: '100%' }}>
      {fixedCollege && (
        <Link
          href={`/colleges/${fixedCollege.id}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            color: 'var(--text-muted)',
            marginBottom: '1.5rem',
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to {fixedCollege.name}
        </Link>
      )}

      <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
        <h1
          style={{
            fontSize: 'clamp(1.9rem, 4vw, 2.5rem)',
            marginBottom: '0.75rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <Sparkles style={{ color: 'var(--accent-primary)' }} aria-hidden="true" />
          AI Mock Questions
        </h1>
        <p style={{ color: 'var(--text-muted)', maxWidth: '640px', margin: '0 auto' }}>
          {fixedCollege
            ? `Generate practice interview questions tailored to your profile for ${fixedCollege.name}.`
            : 'Select a target college or admission route and share your profile details to generate practice interview questions.'}
        </p>
      </div>

      {/* Sample output shown BEFORE any profile/SOP/CV input */}
      <section
        aria-label="Sample AI Mock Questions output"
        style={{
          background: 'var(--surface-1)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.35rem 1.5rem',
          marginBottom: '1.75rem',
        }}
      >
        <h2 style={{ fontSize: '1.05rem', marginBottom: '0.4rem', color: 'var(--foreground)' }}>
          Sample Output (Preview before entering your details)
        </h2>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
          Example practice questions generated in this format:
        </p>
        <ul
          style={{
            paddingLeft: '1.25rem',
            color: 'var(--text-muted)',
            fontSize: '0.88rem',
            lineHeight: 1.6,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.3rem',
            margin: 0,
          }}
        >
          {AI_SAMPLE_QUESTIONS.map((q, idx) => (
            <li key={idx}>{q}</li>
          ))}
        </ul>
      </section>

      {!questions.length && !loading && (
        <form
          onSubmit={handleSubmit}
          noValidate
          style={{
            background: 'var(--surface-1)',
            padding: '1.75rem',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border-color)',
          }}
        >
          {!fixedCollege && (
            <div
              style={{
                marginBottom: '1.75rem',
                paddingBottom: '1.25rem',
                borderBottom: '1px solid var(--border-color)',
              }}
            >
              <label
                htmlFor="ai-collegeId"
                style={{
                  display: 'block',
                  marginBottom: '0.5rem',
                  fontSize: '0.875rem',
                  color: 'var(--accent-primary)',
                  fontWeight: 600,
                }}
              >
                Target College / Admission Route *
              </label>
              <select
                id="ai-collegeId"
                name="collegeId"
                className="input-field"
                value={formData.collegeId}
                onChange={handleChange}
                required
              >
                <option value="">Select College / Admission Route</option>
                {COLLEGES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '1.15rem',
              marginBottom: '1.25rem',
            }}
          >
            <div>
              <label htmlFor="ai-category" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Category
              </label>
              <select id="ai-category" name="category" className="input-field" value={formData.category} onChange={handleChange}>
                <option value="">Select Category (optional)</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {formatAiDropdownLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-gradField" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Graduation Field
              </label>
              <input
                id="ai-gradField"
                type="text"
                name="gradField"
                className="input-field"
                placeholder="e.g. BE in Computer Science"
                value={formData.gradField}
                onChange={handleChange}
              />
            </div>
            <div>
              <label htmlFor="ai-gender" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Gender
              </label>
              <select id="ai-gender" name="gender" className="input-field" value={formData.gender} onChange={handleChange}>
                <option value="">Select Gender (optional)</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {formatAiDropdownLabel(g)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-workEx" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Work Experience (months)
              </label>
              <input
                id="ai-workEx"
                type="text"
                name="workEx"
                className="input-field"
                placeholder="e.g. 24 or Fresher"
                value={formData.workEx}
                onChange={handleChange}
              />
            </div>
            <div>
              <label htmlFor="ai-company" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Company Name (optional)
              </label>
              <input
                id="ai-company"
                type="text"
                name="companyName"
                className="input-field"
                placeholder="e.g. IT consulting firm (avoid internal project names)"
                value={formData.companyName}
                onChange={handleChange}
              />
            </div>
            <div>
              <label htmlFor="ai-percentile" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                CAT Percentile (optional)
              </label>
              <input
                id="ai-percentile"
                type="text"
                name="catPercentile"
                className="input-field"
                placeholder="e.g. 99.5"
                value={formData.catPercentile}
                onChange={handleChange}
              />
            </div>
            <div>
              <label htmlFor="ai-stream" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                12th / Graduation Stream
              </label>
              <input
                id="ai-stream"
                type="text"
                name="stream"
                className="input-field"
                placeholder="e.g. PCM, BBA, CS"
                value={formData.stream}
                onChange={handleChange}
              />
            </div>
            <div>
              <label htmlFor="ai-ugCollege" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Undergrad College Name
              </label>
              <input
                id="ai-ugCollege"
                type="text"
                name="ugCollege"
                className="input-field"
                placeholder="e.g. IIT Delhi, SRCC"
                value={formData.ugCollege}
                onChange={handleChange}
              />
            </div>
            <div>
              <label htmlFor="ai-scores" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                Academic Scores (10/12/Grad)
              </label>
              <input
                id="ai-scores"
                type="text"
                name="academicScores"
                className="input-field"
                placeholder="e.g. 95/92/88"
                value={formData.academicScores}
                onChange={handleChange}
              />
            </div>
          </div>

          <div style={{ marginBottom: '1.15rem' }}>
            <label htmlFor="ai-location" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
              Hometown / Current Location (optional)
            </label>
            <input
              id="ai-location"
              type="text"
              name="location"
              className="input-field"
              placeholder="e.g. Mumbai, Maharashtra"
              value={formData.location}
              onChange={handleChange}
            />
          </div>

          <div style={{ marginBottom: '1.5rem' }}>
            <label htmlFor="ai-family" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
              Family Background (optional)
            </label>
            <textarea
              id="ai-family"
              name="familyBackground"
              className="input-field"
              placeholder="e.g. Family business in textiles (avoid full names or addresses)."
              value={formData.familyBackground}
              onChange={handleChange}
              style={{ minHeight: '76px', resize: 'vertical' }}
            />
          </div>

          <div
            style={{
              marginBottom: '1.5rem',
              padding: '1.15rem',
              background: 'rgba(255, 255, 255, 0.03)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-color)',
            }}
          >
            <label
              htmlFor="ai-cvText"
              style={{
                display: 'block',
                marginBottom: '0.35rem',
                fontSize: '0.875rem',
                fontWeight: 600,
                color: 'var(--accent-primary)',
              }}
            >
              Resume / CV Summary (optional — remove phone/email first)
            </label>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.85rem' }}>
              Upload a text/document file or paste a redacted summary (projects, skills, roles). Do not include phone numbers, email addresses, or confidential employer data.
            </p>

            <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
              <label
                className="btn btn-secondary"
                style={{ cursor: 'pointer', fontSize: '0.84rem', padding: '0.5rem 0.9rem' }}
              >
                <Upload size={15} aria-hidden="true" /> Choose Resume File
                <input
                  type="file"
                  accept=".pdf,.txt,.doc,.docx,.md"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                />
              </label>
              {cvFileName && (
                <span style={{ fontSize: '0.84rem', color: 'var(--accent-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <FileText size={15} aria-hidden="true" /> {cvFileName}
                  <button
                    type="button"
                    onClick={() => {
                      setCvFileName('');
                      setCvText('');
                    }}
                    style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', padding: '0 0.25rem' }}
                    aria-label="Remove resume file"
                  >
                    <X size={14} />
                  </button>
                </span>
              )}
            </div>

            <textarea
              id="ai-cvText"
              name="cvText"
              className="input-field"
              placeholder="Paste a redacted CV summary (projects, roles, skills)..."
              value={cvText}
              onChange={(e) => setCvText(e.target.value)}
              style={{ minHeight: '105px', resize: 'vertical' }}
            />
          </div>

          <div style={{ marginBottom: '1.35rem' }}>
            <label htmlFor="ai-sop" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem' }}>
              Statement of Purpose / Application Essays (optional)
            </label>
            <textarea
              id="ai-sop"
              name="sop"
              className="input-field"
              placeholder="Paste snippets of your SOP (remove personal contact details first)..."
              value={formData.sop}
              onChange={handleChange}
              style={{ minHeight: '110px', resize: 'vertical' }}
            />
          </div>

          {/* Live warning if pasted text contains email/phone patterns */}
          {(contactWarning.hasEmail || contactWarning.hasPhone) && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.6rem',
                padding: '0.85rem 1rem',
                marginBottom: '1.25rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(234, 179, 8, 0.12)',
                border: '1px solid rgba(234, 179, 8, 0.45)',
                color: '#fde68a',
                fontSize: '0.85rem',
                lineHeight: 1.5,
              }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '0.1rem' }} aria-hidden="true" />
              <div>
                <strong>Possible personal contact info detected:</strong>{' '}
                Your text appears to contain{' '}
                {contactWarning.hasEmail && contactWarning.hasPhone
                  ? 'an email address and a phone number'
                  : contactWarning.hasEmail
                  ? 'an email address'
                  : 'a phone number'}
                . Please remove personal contact details before sending to Google Gemini.
              </div>
            </div>
          )}

          {/* Plain-language data & grounding notice */}
          <div
            style={{
              marginBottom: '1.25rem',
              padding: '1rem 1.1rem',
              background: 'rgba(139, 92, 246, 0.08)',
              border: '1px solid rgba(139, 92, 246, 0.28)',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.82rem',
              color: 'var(--text-muted)',
              lineHeight: 1.55,
              display: 'flex',
              gap: '0.6rem',
            }}
          >
            <Info size={18} style={{ flexShrink: 0, color: 'var(--accent-primary)', marginTop: '0.1rem' }} aria-hidden="true" />
            <div>
              <p style={{ margin: '0 0 0.45rem', color: 'var(--foreground)' }}>
                <strong>How this works &amp; what is sent to third-party AI services:</strong>
              </p>
              <p style={{ margin: '0 0 0.4rem' }}>
                When grounded retrieval is enabled, compact profile and keyword terms derived from your inputs are sent to <strong>Voyage AI</strong> to find relevant past approved interview excerpts for the selected college. Your profile fields, SOP text, CV text, and those excerpts (when available) are then sent to <strong>Google Gemini</strong> to generate practice questions. If no excerpts are found, generation is profile-only.
              </p>
              <p style={{ margin: '0 0 0.4rem' }}>
                Our database stores a one-way cryptographic hash of your inputs with generated questions in a cache table (~14 days), a one-way hash plus numeric vector in a query-embedding cache table (~7 days, no raw query text), and your IP address (or account ID when signed in) in rate-limit records (~48 hours) to enforce the daily limit of <strong>3 AI-generated sets per IP per 24 hours when signed out, or 5 per account per 24 hours when signed in</strong>. Cached repeats and generic fallback responses do not count toward your quota.
              </p>
              <p style={{ margin: 0 }}>
                Read our{' '}
                <Link href="/privacy" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Privacy Notice
                </Link>
                ,{' '}
                <a href={GOOGLE_GEMINI_TERMS_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Google Gemini API Terms
                </a>
                ,{' '}
                <a href={GOOGLE_PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Google Privacy Policy
                </a>
                ,{' '}
                <a href={VOYAGE_PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Voyage AI Privacy Policy
                </a>
                , and{' '}
                <a href={VOYAGE_TERMS_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Voyage AI Terms
                </a>
                .
              </p>
            </div>
          </div>

          {/* Required consent checkbox */}
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.65rem',
              fontSize: '0.86rem',
              color: 'var(--foreground)',
              marginBottom: consentError ? '0.45rem' : '1.25rem',
              cursor: 'pointer',
              lineHeight: 1.5,
            }}
          >
            <input
              type="checkbox"
              name="consent"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                if (e.target.checked) setConsentError('');
              }}
              style={{ marginTop: '0.2rem' }}
            />
            <span>
              I consent to sending compact query terms to Voyage AI (when grounded search is active) and the profile, SOP, and CV text I entered above to Google Gemini to generate mock interview questions, and I have removed confidential or third-party personal identifiers. *
            </span>
          </label>
          {consentError && (
            <p role="alert" style={{ color: '#f87171', fontSize: '0.82rem', margin: '0 0 1rem' }}>
              {consentError}
            </p>
          )}

          {error && (
            <div role="alert" style={{ color: '#f87171', marginBottom: '1rem', fontSize: '0.875rem' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', justifyContent: 'center' }}
            disabled={!consent || loading}
            aria-disabled={!consent || loading}
          >
            <Sparkles size={18} aria-hidden="true" /> Generate Mock Questions
          </button>
          {!consent && (
            <p style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.55rem', marginBottom: 0 }}>
              Tick the consent checkbox above to enable question generation.
            </p>
          )}
        </form>
      )}

      {loading && (
        <div style={{ textAlign: 'center', padding: '4rem 0', color: 'var(--text-muted)' }}>
          <Loader2 size={40} className="spin" style={{ margin: '0 auto 1rem', color: 'var(--accent-primary)' }} aria-hidden="true" />
          <p>Generating mock interview questions...</p>
        </div>
      )}

      {questions.length > 0 && !loading && (
        <div style={{ animation: 'fadeIn 0.4s ease-out forwards' }}>
          <h2 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>
            {meta?.fallback ? 'Generic Sample Questions' : 'Your Mock Interview Questions'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginBottom: '1.25rem' }}>
            {meta?.limitReached
              ? 'Daily AI generation limit reached (3 per IP when signed out, or 5 per account when signed in, per 24 hours). Showing generic sample questions — these are not AI-generated or personalised.'
              : meta?.fallback
              ? 'Showing generic sample questions (not AI-generated or personalised) because the AI service is currently unavailable. Your quota was not consumed.'
              : meta?.retrievalMode === 'hybrid'
              ? `Grounded using ${sources.length} past approved transcript excerpt${sources.length === 1 ? '' : 's'} for ${activeCollege?.name ?? 'this college'} (hybrid semantic + keyword search).`
              : meta?.retrievalMode === 'vector'
              ? `Grounded using ${sources.length} past approved transcript excerpt${sources.length === 1 ? '' : 's'} for ${activeCollege?.name ?? 'this college'} (semantic search).`
              : meta?.retrievalMode === 'fts'
              ? `Grounded using ${sources.length} past approved transcript excerpt${sources.length === 1 ? '' : 's'} for ${activeCollege?.name ?? 'this college'} (keyword search fallback).`
              : meta?.groundedInPastTranscripts
              ? `Generated with context from ${meta.contextQuestionCount} past Q&A items for ${activeCollege?.name ?? 'this college'}.`
              : `Generated from your profile only (no matching past transcript excerpts were available for ${activeCollege?.name ?? 'this college'}).`}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', marginBottom: '1.75rem' }}>
            {questions.map((q, idx) => {
              const detail = questionDetails[idx];
              return (
                <div
                  key={idx}
                  style={{
                    padding: '1.25rem 1.4rem',
                    background: 'var(--surface-1)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    borderLeft: '4px solid var(--accent-primary)',
                  }}
                >
                  <p style={{ margin: 0, fontSize: '1.05rem', lineHeight: 1.5 }}>{q}</p>
                  {detail?.whyAsked && (
                    <p
                      style={{
                        margin: '0.45rem 0 0',
                        fontSize: '0.84rem',
                        color: 'var(--text-muted)',
                        lineHeight: 1.45,
                      }}
                    >
                      {detail.whyAsked}
                    </p>
                  )}
                  {detail?.sourceIds && detail.sourceIds.length > 0 && (
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.35rem',
                        marginTop: '0.55rem',
                      }}
                    >
                      {detail.sourceIds.map((sid) => (
                        <a
                          key={sid}
                          href={`#source-${sid}`}
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            padding: '0.15rem 0.45rem',
                            borderRadius: '999px',
                            background: 'rgba(139, 92, 246, 0.14)',
                            border: '1px solid rgba(139, 92, 246, 0.35)',
                            color: 'var(--accent-primary)',
                            textDecoration: 'none',
                          }}
                        >
                          {sid}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {sources.length > 0 && !meta?.fallback && (
            <section
              aria-label="Sources referenced"
              style={{
                marginBottom: '1.75rem',
                padding: '1.15rem 1.35rem',
                background: 'var(--surface-1)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
              }}
            >
              <h3 style={{ fontSize: '1rem', margin: '0 0 0.75rem', color: 'var(--foreground)' }}>
                Sources referenced ({sources.length})
              </h3>
              <ul
                style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem',
                }}
              >
                {sources.map((src) => (
                  <li
                    key={src.id}
                    id={`source-${src.id}`}
                    style={{
                      fontSize: '0.84rem',
                      lineHeight: 1.45,
                      color: 'var(--text-muted)',
                      paddingBottom: '0.55rem',
                      borderBottom: '1px solid var(--border-color)',
                    }}
                  >
                    <div style={{ marginBottom: '0.2rem', color: 'var(--foreground)' }}>
                      <strong style={{ color: 'var(--accent-primary)', marginRight: '0.4rem' }}>
                        [{src.id}]
                      </strong>
                      {src.collegeName}
                      {src.year ? ` · ${src.year}` : ''}
                      {' · '}
                      <Link
                        href={`/colleges/${src.collegeId}/transcripts`}
                        style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}
                      >
                        Browse transcripts
                      </Link>
                    </div>
                    <span>{src.snippet}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setQuestions([]);
                setQuestionDetails([]);
                setSources([]);
                setMeta(null);
              }}
              className="btn btn-secondary"
            >
              Generate Again
            </button>
            {activeCollege && (
              <Link href={`/colleges/${activeCollege.id}/transcripts`} className="btn btn-primary">
                <BookOpen size={18} aria-hidden="true" /> Read Real Transcripts
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

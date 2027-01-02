export interface CollegeInfo {
  id: string;
  name: string;
  city: string;
}

export const COLLEGES: CollegeInfo[] = [
  { id: 'iima', name: 'IIM Ahmedabad', city: 'Ahmedabad' },
  { id: 'iimb', name: 'IIM Bangalore', city: 'Bengaluru' },
  { id: 'iimc', name: 'IIM Calcutta', city: 'Kolkata' },
  { id: 'iiml', name: 'IIM Lucknow', city: 'Lucknow' },
  { id: 'iimk', name: 'IIM Kozhikode', city: 'Kozhikode' },
  { id: 'iimi', name: 'IIM Indore', city: 'Indore' },
  { id: 'iimshillong', name: 'IIM Shillong', city: 'Shillong' },
  { id: 'iimm', name: 'IIM Mumbai', city: 'Mumbai' },
  { id: 'iimudaipur', name: 'IIM Udaipur', city: 'Udaipur' },
  { id: 'iimnagpur', name: 'IIM Nagpur', city: 'Nagpur' },
  { id: 'iimv', name: 'IIM Visakhapatnam', city: 'Visakhapatnam' },
  { id: 'xlri', name: 'XLRI Jamshedpur', city: 'Jamshedpur' },
  { id: 'fms', name: 'FMS Delhi', city: 'New Delhi' },
  { id: 'isb', name: 'ISB Hyderabad', city: 'Hyderabad' },
  { id: 'spjimr', name: 'SPJIMR Mumbai', city: 'Mumbai' },
  { id: 'mdig', name: 'MDI Gurgaon', city: 'Gurugram' },
  { id: 'iift', name: 'IIFT', city: 'New Delhi' },
  { id: 'sjmsom', name: 'IIT Bombay (SJMSOM)', city: 'Mumbai' },
  { id: 'dms', name: 'IIT Delhi (DMS)', city: 'New Delhi' },
  { id: 'tiss', name: 'TISS Mumbai', city: 'Mumbai' },
  { id: 'vgsom', name: 'IIT Kharagpur (VGSOM)', city: 'Kharagpur' },
  { id: 'sibmp', name: 'SIBM Pune', city: 'Pune' },
  { id: 'ximb', name: 'XIMB', city: 'Bhubaneswar' },
  { id: 'iimraipur', name: 'IIM Raipur', city: 'Raipur' },
  { id: 'iimrohtak', name: 'IIM Rohtak', city: 'Rohtak' },
  { id: 'imid', name: 'IMI Delhi', city: 'New Delhi' },
  { id: 'imtg', name: 'IMT Ghaziabad', city: 'Ghaziabad' },
  { id: 'bitsom', name: 'BITSoM', city: 'Mumbai' },
  { id: 'iimamritsar', name: 'IIM Amritsar', city: 'Amritsar' },
  { id: 'iimsambalpur', name: 'IIM Sambalpur', city: 'Sambalpur' },
  { id: 'cap', name: 'IIM CAP', city: 'Multiple Cities' },
  { id: 'jap', name: 'IIM JAP / SAP', city: 'Multiple Cities' },
  { id: 'gim', name: 'GIM Goa', city: 'Goa' },
  { id: 'glim', name: 'Great Lakes Chennai', city: 'Chennai' },
  { id: 'iimkashipur', name: 'IIM Kashipur', city: 'Kashipur' },
  { id: 'tapmi', name: 'TAPMI', city: 'Manipal' },
  { id: 'kjsomaiya', name: 'K J Somaiya', city: 'Mumbai' },
  { id: 'nmims', name: 'NMIMS Mumbai', city: 'Mumbai' },
  { id: 'iitk', name: 'IIT Kanpur', city: 'Kanpur' },
  { id: 'iitm', name: 'IIT Madras', city: 'Chennai' },
  { id: 'iitroorkee', name: 'IIT Roorkee', city: 'Roorkee' }
];

export const CATEGORIES = ['General', 'OBC', 'SC', 'ST', 'EWS', 'Pwd', 'NA'];
export const GRAD_FIELDS = ['Engineer', 'Commerce', 'Arts', 'Science', 'Medical', 'Other'];
export const GENDERS = ['Male', 'Female', 'NA'];

export type Transcript = {
  id: string;
  collegeId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  panelSize: number;
  date: string;
  verdict: 'Converted' | 'Waitlisted' | 'Rejected' | 'Unknown' | 'NA';
  workExperience?: string;
  companyName?: string;
  hasMasters?: boolean;
  questions: { q: string; a: string }[];
  anonymous?: boolean;
  contactInfo?: string;
};

export const TRANSCRIPTS: Transcript[] = [
  {
    id: 't1',
    collegeId: 'iimb',
    category: 'General',
    gradField: 'Engineer',
    gender: 'Male',
    catPercentile: '99.8',
    panelSize: 3,
    date: '2025-02-15',
    verdict: 'Converted',
    questions: [
      { q: "Introduce yourself.", a: "Talked about my work at a tech startup, my engineering background, and my passion for product management." },
      { q: "Why MBA after a good tech job?", a: "Explained how I want to move from executing product features to defining the strategic vision of a product." },
      { q: "What is your opinion on AI replacing coders?", a: "Gave a balanced view. AI will augment developers, but strategic problem-solving will remain human-centric." },
      { q: "Any questions for us?", a: "Asked about the entrepreneurial ecosystem at IIM B." }
    ]
  },
  {
    id: 't2',
    collegeId: 'iimb',
    category: 'OBC',
    gradField: 'Commerce',
    gender: 'Female',
    catPercentile: '97.5',
    panelSize: 2,
    date: '2025-03-01',
    verdict: 'Waitlisted',
    questions: [
      { q: "Take us through your resume.", a: "Highlighted my CA articleship and extracurriculars." },
      { q: "Explain the recent changes in GST slabs.", a: "Explained the rationalization efforts and their impact on FMCG." },
      { q: "Why IIM B and not IIM A since you have a finance background?", a: "Talked about the diverse cohort and case pedagogy." }
    ]
  },
  {
    id: 't3',
    collegeId: 'iima',
    category: 'SC',
    gradField: 'Arts',
    gender: 'Male',
    catPercentile: '94.2',
    panelSize: 3,
    date: '2025-02-28',
    verdict: 'Converted',
    questions: [
      { q: "Who is the current RBI Governor?", a: "Shaktikanta Das." },
      { q: "How does inflation affect a common man?", a: "Spoke about purchasing power parity and daily wage struggles." },
      { q: "Tell us about a time you failed.", a: "Mentioned my attempt at a college festival that didn't go as planned and what I learned." }
    ]
  },
  {
    id: 't4',
    collegeId: 'fms',
    category: 'General',
    gradField: 'Engineer',
    gender: 'Male',
    catPercentile: '99.9',
    panelSize: 2,
    date: '2025-03-10',
    verdict: 'Unknown',
    questions: [
      { q: "Why FMS?", a: "Emphasized ROI, location advantage for corporate connects, and strong alumni base." },
      { q: "What's the difference between Sales and Marketing?", a: "Gave a textbook definition followed by a real-life example from my company." },
      { q: "Sell me this pen.", a: "Used the classic 'supply and demand' approach by asking them to write down their name without a pen." }
    ]
  }
];

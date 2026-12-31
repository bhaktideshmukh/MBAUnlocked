import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { hasExplicitConsent } from '@/lib/privacy';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      collegeId,
      category,
      gradField,
      gender,
      workEx,
      location,
      familyBackground,
      targetCollege,
      sop,
      cvText,
      consent,
    } = body ?? {};

    if (!hasExplicitConsent(consent)) {
      return NextResponse.json(
        { error: 'Please confirm consent to send your inputs to Google Gemini before generating questions.' },
        { status: 400 }
      );
    }

    if (!collegeId) {
      return NextResponse.json({ error: 'collegeId is required' }, { status: 400 });
    }

    const forwarded = req.headers.get('x-forwarded-for');
    const ip = forwarded
      ? forwarded.split(',')[0].trim()
      : req.headers.get('x-real-ip') || 'unknown';

    const rateLimit = await prisma.ipRateLimit.upsert({
      where: { ip },
      update: {},
      create: { ip },
    });

    // Enforced daily limit: 3 generated sets per IP address
    const now = new Date();
    const lastReset = rateLimit.lastResetAt;
    const isSameDay = now.toDateString() === lastReset.toDateString();
    const currentGenerations = isSameDay ? rateLimit.generations : 0;

    if (currentGenerations >= 3) {
      return NextResponse.json({
        limitReached: true,
        groundedInPastTranscripts: false,
        contextQuestionCount: 0,
        questions: [
          'Tell me about yourself and walk me through your resume.',
          `Why do you want to join ${targetCollege}?`,
          cvText
            ? 'Can you elaborate on the most impactful project listed in your CV?'
            : 'Tell me about a major project you worked on.',
          `How does your background in ${gradField || 'your field'} help you in an MBA?`,
          'Can you explain a time you faced a difficult challenge at work or in college?',
          'Where do you see yourself in 5 years?',
          'Why MBA and why now?',
          'Who is the current CEO of the company you work for, and what are their major challenges?',
          'What is your opinion on the recent economic policies in India?',
        ],
      });
    }

    // Fetch past questions for grounding context (if available for this college)
    const previousTranscripts = await prisma.transcript.findMany({
      where: { collegeId },
      include: { questions: true },
      take: 5,
      orderBy: { date: 'desc' },
    });

    const allQs = previousTranscripts.flatMap((t) => t.questions.map((q) => q.q));
    const selectedQs = allQs.sort(() => 0.5 - Math.random()).slice(0, 15);
    const groundedInPastTranscripts = selectedQs.length > 0;

    // Cache lookup using SHA-256 hash of profile/SOP/CV inputs (no raw profile stored in cache table)
    const profileString = `${collegeId}_${category}_${body.catPercentile}_${body.ugCollege}_${gradField}_${body.stream}_${body.academicScores}_${gender}_${workEx}_${body.companyName}_${sop}_${cvText}`
      .toLowerCase()
      .replace(/\s+/g, '');
    const profileHash = crypto.createHash('sha256').update(profileString).digest('hex');

    const cached = await prisma.aiPredictionCache.findUnique({
      where: { profileHash },
    });

    if (cached) {
      return NextResponse.json({
        questions: cached.questions,
        cached: true,
        groundedInPastTranscripts,
        contextQuestionCount: selectedQs.length,
      });
    }

    const contextQuestions = groundedInPastTranscripts
      ? `Here are some actual past interview questions from ${targetCollege} for context:\n- ` +
        selectedQs.join('\n- ')
      : '';

    const systemPrompt = `You are a highly experienced MBA Interview Panelist for ${targetCollege}.
Your task is to generate 8-10 realistic, challenging mock interview questions tailored to the candidate's profile.

QUESTION MIX:
1. Candidate Resume / CV Deep-Dive (2-3 Qs): Specific questions derived directly from their Resume / CV text below.
2. Academic Deep-Dive (2 Qs): Rigorous questions based on their Undergraduate Stream/Major (${gradField} / ${body.stream}).
3. Work Experience / Internships (2 Qs): Specific situational questions about their industry or company (${body.companyName}).
4. SOP / Application Answers (1-2 Qs): If provided, challenge their stated goals and motivations.
5. Current Affairs & Business Domain (1-2 Qs): Recent global or Indian economic/business news relevant to their background.
6. HR & Out-of-the-box (1 Q): Behavioral, ethical dilemma, or curveball questions.

Candidate Profile:
- Target College: ${targetCollege}
- Category: ${category || 'Prefer not to say'}
- CAT Percentile: ${body.catPercentile || 'Not shared'}
- Undergrad College: ${body.ugCollege || 'Not shared'}
- Graduation Field / Stream: ${gradField || 'Not shared'} (${body.stream || 'Not shared'})
- Past Academic Scores (10th/12th/Grad): ${body.academicScores || 'Not shared'}
- Gender: ${gender || 'Prefer not to say'}
- Work Experience: ${workEx || 'Not shared'} (Company: ${body.companyName || 'Not shared'})
- Hometown/Location: ${location || 'Not shared'}
- Family Background: ${familyBackground || 'Not shared'}
- Statement of Purpose (SOP) snippets: ${sop || 'Not provided'}
- Candidate Resume / CV Content: ${cvText || 'Not provided'}

${contextQuestions ? `CONTEXT FROM PAST TRANSCRIPTS:\n${contextQuestions}` : 'No past Q&A rows were found for this college; base questions on the profile above.'}

Return ONLY a valid JSON array of strings, where each string is a question.`;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({
        fallback: true,
        groundedInPastTranscripts: false,
        contextQuestionCount: 0,
        questions: [
          'Tell me about yourself and walk me through your resume.',
          `Why do you want to pursue an MBA from ${targetCollege}?`,
          `How does your background in ${gradField || 'your field'} help you in an MBA?`,
          'What is your biggest weakness and how do you manage it?',
          'Where do you see yourself in 5 years?',
          'Why MBA and why now?',
          'Tell me about a time you demonstrated leadership.',
          'What is your opinion on the recent economic policies in India?',
          'How do you handle failure? Give an example.',
        ],
      });
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${apiKey}`;

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: 'Generate the mock interview questions based on the profile.' }] }],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Gemini API Error:', errorText);
      return NextResponse.json({
        fallback: true,
        groundedInPastTranscripts: false,
        contextQuestionCount: 0,
        questions: [
          'Tell me about yourself and walk me through your profile.',
          `Why do you want to join ${targetCollege}?`,
          `How does your background in ${gradField || 'your field'} help you in an MBA?`,
          'Can you explain a time you faced a difficult challenge at work or in college?',
          'What are your strengths and weaknesses?',
          'Where do you see yourself in 5 years?',
          'Why MBA and why now?',
          'Tell me about a time you had to work with a difficult team member.',
          'What is your opinion on the recent economic policies in India?',
          'How do you plan to contribute to our alumni network?',
        ],
      });
    }

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      throw new Error('No output from Gemini');
    }

    const cleanedText = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const questions = JSON.parse(cleanedText);

    try {
      await prisma.aiPredictionCache.create({
        data: { profileHash, collegeId, questions },
      });

      await prisma.ipRateLimit.update({
        where: { ip },
        data: {
          generations: currentGenerations + 1,
          lastResetAt: isSameDay ? undefined : now,
        },
      });
    } catch (cacheErr) {
      console.error('Failed to save AI cache/quota:', cacheErr);
    }

    return NextResponse.json({
      questions,
      groundedInPastTranscripts,
      contextQuestionCount: selectedQs.length,
    });
  } catch (error: unknown) {
    console.error('AI Mock Questions API Error:', error);
    return NextResponse.json(
      { error: 'Could not generate mock questions right now. Please try again.' },
      { status: 500 }
    );
  }
}

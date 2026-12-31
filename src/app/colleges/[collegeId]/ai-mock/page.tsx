import { use } from 'react';
import AiMockWorkspace from '@/components/AiMockWorkspace';

export default function CollegeAIMockInterviewPage({
  params,
}: {
  params: Promise<{ collegeId: string }>;
}) {
  const { collegeId } = use(params);
  return <AiMockWorkspace fixedCollegeId={collegeId} />;
}

import type { Metadata } from 'next';
import SpeakingCheck from './SpeakingCheck';
import { SPEAKING_CHECK_TITLE } from '@/lib/speakingCheck';

const description = '드림이 질문을 듣고 영어로 답하는 방문 전 말하기 테스트예요. 단어 설명, 문장 만들기, 그림 설명을 포함한 10문항에 답하고 녹음을 제출해요.';
const image = '/speaking-check/placement-test-share-v1.jpg';

export const metadata: Metadata = {
  title: SPEAKING_CHECK_TITLE + ' | 드림아카데미',
  description,
  alternates: { canonical: '/speaking-check' },
  openGraph: {
    title: SPEAKING_CHECK_TITLE,
    description,
    url: '/speaking-check',
    siteName: '드림아카데미',
    type: 'website',
    locale: 'ko_KR',
    images: [{ url: image, width: 1200, height: 630, alt: '드림이와 그림 설명, 영어 녹음이 함께 보이는 드림아카데미 방문 전 말하기 테스트' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: SPEAKING_CHECK_TITLE,
    description,
    images: [image],
  },
  robots: { index: false, follow: false },
};

export default function Page() {
  return <SpeakingCheck />;
}

import SpeakingCheck from './SpeakingCheck';
import {SPEAKING_CHECK_TITLE} from '@/lib/speakingCheck';
export const metadata={title: SPEAKING_CHECK_TITLE + ' | 드림아카데미',robots:{index:false,follow:false}};
export default function Page(){return <SpeakingCheck/>;}

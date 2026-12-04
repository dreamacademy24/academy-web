export type SpeakingQuestion={id:string;kind:string;group:string;prompt:string;source:string;word:string|null;image:string|null;audio:string};
export const SPEAKING_CHECK_TITLE = 'Pre-arrival Placement Test';
export const SPEAKING_VERSION='purple-scan-20261204-v4';
export const questionBank:SpeakingQuestion[]=[
  {
    "id": "home",
    "kind": "personal",
    "group": "younger",
    "prompt": "Let's talk about your hometown. Where is your hometown?",
    "source": "PDF p2 · Topic 1 Q1",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/home.mp3"
  },
  {
    "id": "home-like",
    "kind": "personal",
    "group": "younger",
    "prompt": "What do you like about your hometown?",
    "source": "PDF p2 · Topic 1 Q2",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/home-like.mp3"
  },
  {
    "id": "home-important",
    "kind": "personal",
    "group": "younger",
    "prompt": "How important is your hometown to you?",
    "source": "PDF p2 · Topic 1 Q4",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/home-important.mp3"
  },
  {
    "id": "travel-favorite",
    "kind": "personal",
    "group": "younger",
    "prompt": "What was your favorite place or country among all the places you have visited, and why?",
    "source": "PDF p2 · handwritten 1",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/travel-favorite.mp3"
  },
  {
    "id": "travel-least",
    "kind": "personal",
    "group": "younger",
    "prompt": "What was your least favorite place or country among all the places you have visited, and why?",
    "source": "PDF p2 · handwritten 2",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/travel-least.mp3"
  },
  {
    "id": "weekday",
    "kind": "personal",
    "group": "older",
    "prompt": "What activities do you usually do on a weekday after school?",
    "source": "PDF p3 · Section B Q1",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/weekday.mp3"
  },
  {
    "id": "study-tools",
    "kind": "personal",
    "group": "older",
    "prompt": "Do you prefer reading books or using a tablet or computer to study? Why?",
    "source": "PDF p3 · Section B Q8",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/study-tools.mp3"
  },
  {
    "id": "smartphones",
    "kind": "personal",
    "group": "older",
    "prompt": "Can you explain the advantages and disadvantages of using smartphones for studying?",
    "source": "PDF p3 · Section C Q3",
    "word": null,
    "image": null,
    "audio": "/speaking-check/audio/smartphones.mp3"
  },
  {
    "id": "explain-tiptoe",
    "kind": "explain",
    "group": "both",
    "prompt": "What does tiptoe mean? Explain it in English.",
    "source": "PDF p3 · handwritten Explain",
    "word": "tiptoe",
    "image": null,
    "audio": "/speaking-check/audio/explain-tiptoe.mp3"
  },
  {
    "id": "explain-melt",
    "kind": "explain",
    "group": "both",
    "prompt": "What does melt mean? Explain it in English.",
    "source": "PDF p3 · handwritten Explain",
    "word": "melt",
    "image": null,
    "audio": "/speaking-check/audio/explain-melt.mp3"
  },
  {
    "id": "explain-drip",
    "kind": "explain",
    "group": "both",
    "prompt": "What does drip mean? Explain it in English.",
    "source": "PDF p3 · handwritten Explain",
    "word": "drip",
    "image": null,
    "audio": "/speaking-check/audio/explain-drip.mp3"
  },
  {
    "id": "explain-blunt",
    "kind": "explain",
    "group": "both",
    "prompt": "What does blunt mean? Explain it in English.",
    "source": "PDF p3 · handwritten Explain",
    "word": "blunt",
    "image": null,
    "audio": "/speaking-check/audio/explain-blunt.mp3"
  },
  {
    "id": "explain-portable",
    "kind": "explain",
    "group": "both",
    "prompt": "What does portable mean? Explain it in English.",
    "source": "PDF p3 · handwritten Explain",
    "word": "portable",
    "image": null,
    "audio": "/speaking-check/audio/explain-portable.mp3"
  },
  {
    "id": "explain-whisk",
    "kind": "explain",
    "group": "both",
    "prompt": "What does whisk mean? Explain it in English.",
    "source": "PDF p3 · handwritten Explain",
    "word": "whisk",
    "image": null,
    "audio": "/speaking-check/audio/explain-whisk.mp3"
  },
  {
    "id": "sentence-bunch",
    "kind": "sentence",
    "group": "both",
    "prompt": "Make a sentence using the word bunch.",
    "source": "PDF p3 · handwritten Make sentence",
    "word": "bunch",
    "image": null,
    "audio": "/speaking-check/audio/sentence-bunch.mp3"
  },
  {
    "id": "sentence-bite",
    "kind": "sentence",
    "group": "both",
    "prompt": "Make a sentence using the word bite.",
    "source": "PDF p3 · handwritten Make sentence",
    "word": "bite",
    "image": null,
    "audio": "/speaking-check/audio/sentence-bite.mp3"
  },
  {
    "id": "sentence-stir",
    "kind": "sentence",
    "group": "both",
    "prompt": "Make a sentence using the word stir.",
    "source": "PDF p3 · handwritten Make sentence",
    "word": "stir",
    "image": null,
    "audio": "/speaking-check/audio/sentence-stir.mp3"
  },
  {
    "id": "sentence-stale",
    "kind": "sentence",
    "group": "both",
    "prompt": "Make a sentence using the word stale.",
    "source": "PDF p3 · handwritten Make sentence",
    "word": "stale",
    "image": null,
    "audio": "/speaking-check/audio/sentence-stale.mp3"
  },
  {
    "id": "sentence-shrink",
    "kind": "sentence",
    "group": "both",
    "prompt": "Make a sentence using the word shrink.",
    "source": "PDF p3 · handwritten Make sentence",
    "word": "shrink",
    "image": null,
    "audio": "/speaking-check/audio/sentence-shrink.mp3"
  },
  {
    "id": "sentence-fray",
    "kind": "sentence",
    "group": "both",
    "prompt": "Make a sentence using the word fray.",
    "source": "PDF p3 · handwritten Make sentence",
    "word": "fray",
    "image": null,
    "audio": "/speaking-check/audio/sentence-fray.mp3"
  },
  {
    "id": "compare",
    "kind": "compare",
    "group": "both",
    "prompt": "Please describe the differences between the two pictures in English.",
    "source": "PDF p4 · Task 3",
    "word": null,
    "image": "/speaking-check/compare-cities-v2.webp",
    "audio": "/speaking-check/audio/compare-en-v2.mp3"
  },
  {
    "id": "lost-mom",
    "kind": "roleplay",
    "group": "both",
    "prompt": "The picture shows a child who has gotten lost at an amusement park and is trying to find her mother.\n\nPlease explain the situation in English to someone nearby and ask them to help you find your mother.",
    "source": "PDF p5 · Scenario 2",
    "word": null,
    "image": "/speaking-check/lost-mom-v2.webp",
    "audio": "/speaking-check/audio/lost-mom-en-v2.mp3"
  }
];
const homeTopic = 'Topic 1 · Home & Accommodation';
const travelTopic = 'Travel Experiences';
const olderTopic = 'Weekdays & Technology';

const topicByQuestion = new Map<string, string>([
  ['home', homeTopic],
  ['home-like', homeTopic],
  ['home-important', homeTopic],
  ['travel-favorite', travelTopic],
  ['travel-least', travelTopic],
  ['weekday', olderTopic],
  ['study-tools', olderTopic],
  ['smartphones', olderTopic],
]);

export function speakingTopic(questionId: string): string | undefined {
  return topicByQuestion.get(questionId);
}

export type AgeBand='younger'|'older';
export const SPEAKING_MAX_AGE = 120;

export function isSpeakingAge(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= SPEAKING_MAX_AGE;
}

export function speakingAgeBand(age: number): AgeBand {
  return age < 11 ? 'younger' : 'older';
}

export function chooseQuestions(age:AgeBand,seed:number,all=false):SpeakingQuestion[]{
 const take=(items:SpeakingQuestion[],n:number)=>Array.from({length:Math.min(n,items.length)},(_,i)=>items[(seed+i)%items.length]);
 const easy = questionBank.filter(q => q.id === 'home' || q.id === 'home-like');
 const followUp = questionBank.filter(q => q.group === age && !easy.includes(q));
 const explanations = questionBank.filter(q => q.kind === 'explain');
 const sentences = questionBank.filter(q => q.kind === 'sentence');
 const pictures = questionBank.filter(q => q.image !== null);

 return [
   ...easy,
   ...take(followUp, all ? followUp.length : 1),
   ...take(explanations, all ? explanations.length : 2),
   ...take(sentences, all ? sentences.length : 3),
   ...pictures,
 ];
}
export const SPEAKING_MAX_BYTES=3*1024*1024;
export function validName(value:unknown):value is string{return typeof value==='string'&&value.trim().length>=1&&value.trim().length<=80&&!/[<>\x00-\x1f]/.test(value);}
export function audioFormat(type:string,bytes:Uint8Array):string|null{
 const mime=type.split(';')[0].toLowerCase();
 if(['audio/webm','video/webm'].includes(mime)&&bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3)return 'webm';
 if(['audio/mp4','video/mp4','audio/x-m4a'].includes(mime)&&String.fromCharCode(...bytes.slice(4,8))==='ftyp')return 'mp4';
 if(['audio/ogg','application/ogg'].includes(mime)&&String.fromCharCode(...bytes.slice(0,4))==='OggS')return 'ogg';
 return null;
}

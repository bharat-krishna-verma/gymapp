import { useState } from 'react';

const QUESTIONS = [
  'Has a doctor told you to avoid or limit exercise because of a heart condition?',
  'Do you feel chest pain when you are active?',
  'Do you have a joint or bone problem that exercise could make worse?',
];

export function Screening({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [answers, setAnswers] = useState<Array<'yes' | 'no' | null>>([null, null, null]);
  const [adult, setAdult] = useState(false);
  const [ack, setAck] = useState(false);
  const flagged = answers.some((answer) => answer === 'yes');
  const ready = answers.every((answer) => answer !== null) && adult && (!flagged || ack);

  return (
    <main className="screen-page">
      <button className="texty" onClick={onBack}>
        Back
      </button>
      <h1>Before you train</h1>
      <p className="lede">Form Coach does not diagnose or treat anything. Answer honestly, then train within what you already know is safe.</p>
      {QUESTIONS.map((question, index) => (
        <fieldset key={question}>
          <legend>{question}</legend>
          <label>
            <input
              type="radio"
              name={`q${index}`}
              checked={answers[index] === 'no'}
              onChange={() => setAnswers((current) => current.map((answer, i) => (i === index ? 'no' : answer)))}
            />
            No
          </label>
          <label>
            <input
              type="radio"
              name={`q${index}`}
              checked={answers[index] === 'yes'}
              onChange={() => setAnswers((current) => current.map((answer, i) => (i === index ? 'yes' : answer)))}
            />
            Yes
          </label>
        </fieldset>
      ))}
      <label className="check">
        <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
        I am 18 or older
      </label>
      {!adult && <p className="warn">This version is for adults.</p>}
      {flagged && (
        <div className="warn">
          <p>Talk with a qualified professional before you train. You can still look around, but this app will not clear you to exercise.</p>
          <label className="check">
            <input type="checkbox" checked={ack} onChange={(event) => setAck(event.target.checked)} />
            I understand this is not medical advice
          </label>
        </div>
      )}
      <button className="primary" disabled={!ready} onClick={onDone}>
        Continue
      </button>
    </main>
  );
}

const paths = {
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20",
  down: "m6 9 6 6 6-6",
  download: "M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4",
  lock: "M5 10h14q1 0 1 2v8q0 2-2 2H6q-2 0-2-2v-8q0-2 1-2M7 10V7a5 5 0 0 1 10 0v3M12 15v2",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.3",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3",
  play: "M6 4.7Q6 3 7.5 4L20 11.2q1.3.8 0 1.6L7.5 20Q6 21 6 19.3Z",
  hangup: "M2 11q10-7 20 0v5q0 1-1 .8L16 15l-.6-3.1q-3.4-1.1-6.8 0L8 15l-5 1.8Q2 17 2 16z",
  wave: "M2 10v4m5-8v12m5-16v20m5-15v10m5-7v4",
  check: "m4 12 5 5L20 6",
  alert: "M10.3 4.2a2 2 0 0 1 3.4 0l8.1 14A1.9 1.9 0 0 1 20 21H4a1.9 1.9 0 0 1-1.8-2.8zM12 10v4m0 3v.2",
  plus: "M12 4v16M4 12h16",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="icon" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} fill={name === "play" ? "currentColor" : "none"} />
    </svg>
  );
}

export function CallError({ message }: { message: string }) {
  return <p className="error" role="alert"><Icon name="alert" />{message}</p>;
}

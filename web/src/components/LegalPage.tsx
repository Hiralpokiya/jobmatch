// Public pages (no sign-in needed): /privacy and /terms. Google's consent screen links to them.
// Plain and honest: what JobMatch stores, why, who else sees it, and how to delete it.
const ISSUES = "https://github.com/Hiralpokiya/jobmatch/issues";
const UPDATED = "December 28, 2026";

function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="muted">Last updated {UPDATED}</p>
      <p>JobMatch is a personal job-search tool built and run by Hiral Pokiya as a portfolio project. This page explains what it stores and why.</p>

      <h2>What JobMatch stores</h2>
      <ul>
        <li><b>Your account:</b> email, name, and a scrypt hash of your password (never the password itself). If you use Google sign-in: your Google account id, email and name.</li>
        <li><b>What you add:</b> resumes you upload (their text), tailored resume versions, the applications you track, your autofill profile answers, and LinkedIn connections if you import them.</li>
        <li><b>If you connect Gmail:</b> an encrypted access token, and for job-related emails only: sender, subject, date and Gmail's short preview. When you open an email in JobMatch, its full content is loaded from Gmail to show it to you; it is not stored and not sent anywhere else. Personal emails are filtered out and not shown.</li>
        <li><b>Usage counts:</b> how many AI features you used each day, for the daily limit.</li>
      </ul>

      <h2>How it's used</h2>
      <p>Only to run JobMatch for you: matching jobs to your resume, tailoring, tracking applications, sorting job emails and updating your application status. Your data is not sold, not used for ads, and not shared with other users.</p>

      <h2>Google user data</h2>
      <p>JobMatch asks Google only for read-only Gmail access, and only to show your job-related emails and update your applications. JobMatch's use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>, including the Limited Use requirements. Gmail data is not used to train AI models and is not shared except as described below.</p>

      <h2>Services JobMatch uses</h2>
      <ul>
        <li><b>OpenAI:</b> your resume text and a job description are sent when you use AI tailoring, AI answers, or match scoring; the sender, subject and preview of job emails the rules can't sort may be sent to sort them. OpenAI doesn't use API data to train its models by default.</li>
        <li><b>Hosting:</b> Render (the app) and Neon (the database) store the data above. Public job postings come from company job boards and Adzuna.</li>
      </ul>

      <h2>Your choices</h2>
      <ul>
        <li><b>Disconnect Gmail</b> any time from the Inbox: it cancels the access at Google and deletes the saved emails. You can also remove access in your Google Account under Security, Third-party access.</li>
        <li><b>Delete resumes and applications</b> in the app any time.</li>
        <li><b>Delete your account</b> in Profile &amp; autofill, under Delete account. It removes your account and everything in it right away, including saved emails, and cancels Gmail access.</li>
      </ul>

      <h2>Security</h2>
      <p>Passwords are hashed, sign-in uses secure HttpOnly cookies, Gmail tokens are encrypted (AES-256-GCM), and every database query is limited to your own account.</p>

      <h2>Contact</h2>
      <p>Questions or problems: <a href={ISSUES} target="_blank" rel="noreferrer">open an issue on GitHub</a>.</p>
    </>
  );
}

function Terms() {
  return (
    <>
      <h1>Terms of service</h1>
      <p className="muted">Last updated {UPDATED}</p>
      <p>JobMatch is a free personal project, offered as is, for testing and portfolio purposes.</p>
      <ul>
        <li>Use it for your own job search. Don't try to access other people's data, overload the service, or misuse the AI features.</li>
        <li>You're responsible for what you submit to employers. JobMatch's matches, tailored resumes and AI drafts can be wrong: review everything before you use it. JobMatch never submits applications for you.</li>
        <li>Job postings come from third-party sites and may be out of date.</li>
        <li>The service may change, have limits (such as the daily AI limit), or stop at any time. No guarantees are made about availability or results.</li>
        <li>Accounts that abuse the service may be removed.</li>
      </ul>
      <p>See the <a href="/privacy">privacy policy</a> for how data is handled. Questions: <a href={ISSUES} target="_blank" rel="noreferrer">open an issue on GitHub</a>.</p>
    </>
  );
}

export function LegalPage({ page }: { page: "privacy" | "terms" }) {
  return (
    <main className="legal">
      <a className="legal-brand" href="/">JobMatch</a>
      <article>{page === "privacy" ? <Privacy /> : <Terms />}</article>
      <footer className="muted"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>
    </main>
  );
}

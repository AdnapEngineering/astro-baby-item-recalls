/** CPSC's own list of its safety warnings. */
export function WarningsLink() {
  return (
    <a
      href="https://www.cpsc.gov/Recalls?view=psw"
      target="_blank"
      rel="noopener noreferrer"
      className="link link-primary"
    >
      CPSC's safety warnings<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** Says that warnings are not here, wherever finding nothing could be read as "no known danger". */
export default function WarningsNotice() {
  return (
    <p>
      Some unsafe products get a warning instead of a recall, often because the seller would not
      agree to one. Those are not on this site yet, so check <WarningsLink /> too.
    </p>
  );
}

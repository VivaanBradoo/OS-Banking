# AxisLedger Banking Website

A frontend banking project with:

- User signup/signin
- Multiple bank accounts per user
- Transfer system protected by:
- `BinarySemaphore` (only one transfer in transfer critical section)
- `Mutex` locks on source/destination accounts

## Run

You can run it in either way:

1. Open `index.html` directly in a browser.
2. Or serve locally:
   - `python -m http.server 5500`
   - Visit `http://localhost:5500`

## How Locking Works

- Every transfer waits on a global binary semaphore.
- Then it acquires two account mutexes (sorted by account id) to avoid deadlocks.
- Transfer happens only after locks are held.
- Locks and semaphore are always released in `finally`.

Use the `Run Concurrent Transfer Demo` button to trigger two transfers at once and inspect the lock activity log.

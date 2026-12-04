# Performance investigation

The deployed site currently feels fast in the user's manual check. On this workstation the local production build against disposable Neon reproduced a nearly 10-second sign-in POST. The guarded development baseline reproduced a successful 7.27-second sign-in followed by a 5.22-second Dashboard HTTP 500. Dashboard waited 5.00 seconds for checkout and issued zero SQL statements. Next.js spent about 69 ms on that route in the failing request.

## Findings and changes

- **Sign-in and restore.** Cold sign-ins issued ten serial statements covering quota, credential reads, capacity and the device/session transaction. Recognized-browser sign-in with a warm capacity sample used nine. The baseline production build took 9.94 s for the cold POST plus 3.80 s for Dashboard. Sign-in Server-Timing records quota, credential, password, session and pool phases. These workstation results do not attribute the earlier hosted issue to one phase.
- **Connectivity.** Three fresh read-only Neon connections took 1.33, 1.63 and 2.19 s to reach PostgreSQL ready. Cumulative marks from initiation were DNS 1–5 ms, TCP 231–728 ms and TLS 562–964 ms. The remainder includes PostgreSQL/auth readiness. A catalog probe returned three rows through a limit node and PostgreSQL execution was 0.078–0.084 ms, versus 220–896 ms measured by the driver. Neither Neon suspension nor a particular lock or handshake failure was isolated. The checkout-timeout evidence precedes SQL execution.
- **Picker.** The baseline issued session, student eligibility and metadata reads in sequence on open, search and selection. The candidate reuses the protected pages' joined session/profile lookup and retains fresh authorization and signed ticket issuance. Browser search remains debounced, and obsolete UI responses are discarded. The small disposable catalog plan does not justify an index.
- **Rejected evaluation.** The minimum sample and gross speed limit independently reproduced HTTP 400. The historical responses lacked bodies and cannot be identified with certainty. Both reproduced server 400s ran five serial queries. Early Finish now stays local with the exact draft intact. A direct invalid sample still passes origin, session, device, profile and ticket checks before rejection. It avoids result, capacity, quota and transcript queries and scoring.
- **Valid evaluation.** Two serial statements were removed by combining eligibility with the session lookup and using the already-validated immutable reference for the new result reply. Replay still reads the persisted reference. Both the transaction-time account recheck and publication/deletion guards remain.
- **Sign-out and background work.** Sign-out already uses one authoritative revocation statement. Successful login audit and maintenance now run in sequence after response. A new Dashboard checkout still appeared in candidate traces. Removing background overlap is a bounded improvement. It does not establish the original timeout's cause.

The table cells show **browser action to usable · HTTP total/TTFB (SQL statements/serial trips)**, in milliseconds. Sign-in shows API then final dashboard document. An asterisk identifies server response timing when browser teardown did not yield complete fetch timing. RSC TTFB can precede render completion. Results readiness is the destination comparison-ready marker. The speed-rejection browser action includes a ticket request. Cells are single samples, not percentiles. The fresh-app baseline used a new browser and the candidate reused a registered browser. The recognized-browser row is a separate warm sample. The original guarded baseline stopped at the observed checkout failure. The candidate completed the full guarded flow.

## Browser measurements against disposable Neon

| Workflow | Production build before | Production build after | Guarded dev after |
| --- | ---: | ---: | ---: |
| Guest Home | 170 · 66/9 (0/0) | 99 · 9/9 (0/0) | 262 · 94/90 (0/0) |
| Student sign-in → Dashboard, fresh app | 13923 · 9936/9935 (10/10) + 3800/3797 (2/2) | 12539 · 7274/7274 (10/10) + 5122/5119 (2/2) | 13660 · 9300/9299 (10/10) + 4197/4194 (2/2) |
| Authenticated Home → Dashboard | 1880 · 1780/1775 (2/2) | 560 · 476/471 (2/2) | 964 · 842/838 (2/2) |
| Student Typing | 384 · 257/21 (1/1) | 385 · 249/21 (1/1) | 625 · 385/158 (1/1) |
| Open dictation picker | 1847 · 1650/1649 (3/3) | 840 · 479/478 (2/2) | 842 · 598/597 (2/2) |
| Search published dictations | 3825 · 3141/3140 (3/3) | 806 · 463/462 (2/2) | 805 · 457/456 (2/2) |
| Select dictation | 1340 · 903/902 (3/3) | 829 · 460/459 (2/2) | 836 · 492/491 (2/2) |
| Finish below minimum | 2327 · 2279/2278 (5/5) | 28 · local | 27 · local |
| 400 above gross speed limit | 2784 · 1968/1967 (5/5) | 712 · 242/241 (1/1) | 936 · 293/292 (1/1) |
| Evaluate and render score | 6804 · 6736/6735 (14/14) | 4155 · 4090/4089 (12/12) | 7845 · 7773/7771 (12/12) |
| Open usable saved comparison | 591 · 484/13 (2/2) | 573 · 468/13 (2/2) | 2128 · 1995/380 (2/2) |
| Student Dictations | 1391 · 1288/13 (2/2) | 580 · 469/12 (2/2) | 711 · 559/98 (2/2) |
| Student Results | 588 · 489/11 (2/2) | 880 · 773/11 (2/2) | 1634 · 1529/92 (2/2) |
| Student Profile | 378 · 252/16 (1/1) | 334 · 239/10 (1/1) | 1566 · 1448/97 (1/1) |
| Student Dashboard | 799 · 707/7 (2/2) | 565 · 462/7 (2/2) | 1776 · 1696/30 (2/2) |
| Student sign-out | 361 · 245/244 (1/1)* | 328 · 233/232 (1/1)* | 431 · 268/267 (1/1)* |
| Recognized-browser sign-in | 8858 · 5941/5940 (9/9) + 2787/2781 (2/2) | 7768 · 4447/4446 (9/9) + 3200/3196 (2/2) | 6769 · 5069/5068 (9/9) + 1555/1551 (2/2) |
| Student sign-out after second login | 338 · 223/223 (1/1)* | 1362 · 934/933 (1/1)* | 1884 · 1433/1432 (1/1)* |
| Administrator sign-in | 3974 · 2162/2161 (4/4) + 2805/1668 (3/3) | 2409 · 1809/1808 (4/4) + 691/466 (3/3) | 5862 · 5131/5130 (4/4) + 826/605 (3/3) |
| Admin Students | 1233 · 1111/9 (3/3) | 780 · 685/5 (3/3) | 1910 · 1744/114 (3/3) |
| Admin Dictations | 1131 · 1045/9 (2/2) | 553 · 457/5 (2/2) | 734 · 569/117 (2/2) |
| Admin Results | 770 · 674/10 (2/2) | 546 · 460/5 (2/2) | 1765 · 1646/117 (2/2) |
| Admin Login history | 899 · 775/8 (3/3) | 766 · 684/4 (3/3) | 3817 · 3685/89 (3/3) |
| Admin Overview | 1262 · 1167/8 (2/2) | 815 · 739/4 (2/2) | 749 · 644/30 (2/2) |
| Administrator sign-out | 352 · 227/227 (1/1)* | 825 · 404/404 (1/1)* | 866 · 367/367 (1/1)* |

### Loopback control

| Workflow | Production build before | Production build after |
| --- | ---: | ---: |
| Guest Home | 158 · 63/8 (0/0) | 105 · 8/7 (0/0) |
| Student sign-in → Dashboard, fresh app | 351 · 139/139 (10/10) + 32/30 (2/2) | 361 · 204/203 (10/10) + 33/30 (2/2) |
| Authenticated Home → Dashboard | 96 · 18/16 (2/2) | 113 · 25/20 (2/2) |
| Student Typing | 146 · 28/23 (1/1) | 155 · 20/18 (1/1) |
| Open dictation picker | 76 · 20/19 (3/3) | 65 · 17/16 (2/2) |
| Search published dictations | 292 · 16/15 (3/3) | 289 · 15/14 (2/2) |
| Select dictation | 39 · 9/7 (3/3) | 50 · 8/7 (2/2) |
| Finish below minimum | 42 · 18/17 (5/5) | 22 · local |
| 400 above gross speed limit | 33 · 14/13 (5/5) | 35 · 15/14 (1/1) |
| Evaluate and render score | 86 · 35/33 (14/14) | 89 · 32/31 (12/12) |
| Open usable saved comparison | 107 · 18/14 (2/2) | 99 · 10/6 (2/2) |
| Student Dictations | 131 · 22/12 (2/2) | 99 · 14/7 (2/2) |
| Student Results | 103 · 20/12 (2/2) | 82 · 10/6 (2/2) |
| Student Profile | 132 · 23/16 (1/1) | 101 · 8/5 (1/1) |
| Student Dashboard | 129 · 22/12 (2/2) | 79 · 9/5 (2/2) |
| Student sign-out | 137 · 9/9 (1/1)* | 132 · 8/8 (1/1)* |
| Recognized-browser sign-in | 182 · 73/72 (9/9) + 9/6 (2/2) | 219 · 78/77 (9/9) + 10/8 (2/2) |
| Student sign-out after second login | 79 · 4/4 (1/1)* | 114 · 8/7 (1/1)* |
| Administrator sign-in | 201 · 79/79 (4/4) + 9/7 (3/3) | 184 · 60/59 (4/4) + 13/9 (3/3) |
| Admin Students | 131 · 24/9 (3/3) | 150 · 26/12 (3/3) |
| Admin Dictations | 103 · 7/4 (2/2) | 117 · 16/9 (2/2) |
| Admin Results | 133 · 18/10 (2/2) | 133 · 16/5 (2/2) |
| Admin Login history | 129 · 21/11 (3/3) | 131 · 17/8 (3/3) |
| Admin Overview | 100 · 12/6 (2/2) | 115 · 12/5 (2/2) |
| Administrator sign-out | 115 · 8/8 (1/1)* | 114 · 8/7 (1/1)* |

## Remaining gates

Cold guarded candidate sign-in plus Dashboard still took 13.66 s and valid evaluation took 7.85 s. The measured checkout and wire time explain why a local URL can feel different from the fast deployment the user now reports. An isolated same-region Preview needs repeated cold and warm p50/p95 samples, browser waterfalls, Vercel/Neon region confirmation, pool queues and connection timing, and lock and database execution evidence. Leave guarded development checks enabled. Compare connection strategies only with identical permissions and TLS validation on disposable data. No additional service or shared data cache is justified by this evidence.

Redacted browser timing and statement-label artifacts are in the local scratch directory /tmp/stenotype-overhaul. They omit query strings, sensitive SQL values, cookies and transcripts. [Hosted prerequisites](../DATABASE_ROLLOUT.md)

# Every run of the ordinary requests

One line per run, in the order they were made ([how they are run and counted](bench.md#ordinary-requests)). The times go from the
sentence to the finished answer, writing and running together. Runs marked "wrong check" or "spoilt" do not count: the check
itself was at fault, or the game or a usage limit ended the run.

| Set | Request | Result | Request | Follow-up | Calls | Cost |
|---|---|---|---|---|---|---|
| v1 | beach | done | 55 s | 36 s | 16 | $0.42 |
| v1 | skyscraper | request: own loop, geometry | 56 s | 18 s | 14 | $0.31 |
| v1 | bodyguards | request failed; request: own loop, geometry | 49 s | 12 s | 15 | $0.39 |
| v1 | dancers | done | 47 s | 66 s | 18 | $0.54 |
| v1 | dog | done | 33 s | 18 s | 11 | $0.26 |
| v1 | fight | done | 25 s | 76 s | 18 | $0.36 |
| v2 | dog | done | 25 s | 17 s | 18 | $0.26 |
| v2 | beach | request failed | 151 s | 15 s | 26 | $0.59 |
| v2 | fight | done | 42 s | 50 s | 31 | $0.38 |
| v2 | fast-car | done | 38 s | 18 s | 26 | $0.45 |
| v2 | suit | done | 58 s | 12 s | 24 | $0.60 |
| v2 | dutch-truck | done | 36 s | 9 s | 15 | $0.28 |
| v2 | storm | done | 17 s | 20 s | 12 | $0.21 |
| v2 | five-stars | done | 20 s | 19 s | 11 | $0.13 |
| v2 (wrong check) | gun-shop | request failed; follow-up failed | 37 s | 19 s | 21 | $0.40 |
| v2 | building-car-pink | done | 59 s | none | 19 | $0.30 |
| v2 | empty-street | done | 54 s | 42 s | 18 | $0.25 |
| v2 | orbit-camera | done | 99 s | none | 13 | $0.27 |
| v2 | helicopter | follow-up failed | 366 s | 282 s | 41 | $0.65 |
| v2 | cones | done | 48 s | 32 s | 19 | $0.34 |
| v2 | cones | done | 39 s | 25 s | 28 | $0.33 |
| v2 | slow-motion | done | 16 s | 5 s | 7 | $0.09 |
| v2 | radio | done | 23 s | 8 s | 15 | $0.30 |
| v2 | blow-up | done | 35 s | 27 s | 20 | $0.30 |
| v2 | peds-shake-hands | done | 46 s | none | 9 | $0.12 |
| v2 (spoilt) | paint-street-pink | request failed | 56 s | none | 17 | $0.31 |
| v2 | bodyguards | done | 21 s | 52 s | 21 | $0.32 |
| v2 | dancers | request: own geometry; follow-up failed | 45 s | 31 s | 23 | $0.46 |
| v2 | skyscraper | follow-up: own geometry | 59 s | 69 s | 24 | $0.49 |
| v2 | red-dress | done | 45 s | 44 s | 36 | $0.61 |
| v2 (spoilt) | car-drop | request failed; the follow-up did not run | 88 s | – | 15 | $0.34 |
| v2 | portrait | follow-up: own geometry | 21 s | 56 s | 16 | $0.33 |
| v2 | film-driveby | done | 38 s | 31 s | 15 | $0.19 |
| v2 | co-op | done | 8 s | 23 s | 12 | $0.14 |
| v2 (spoilt) | talk | follow-up failed | 172 s | 75 s | 27 | $0.36 |
| v2 (spoilt) | ramp | request failed; follow-up failed; follow-up: own geometry | 21 s | 46 s | 18 | $0.33 |
| v2 (spoilt) | mission | request failed; request: own geometry; the follow-up did not run | 128 s | – | 28 | $0.95 |
| v2 | fast-car | request failed | 42 s | 21 s | 14 | $0.42 |
| v2 | film-driveby | done | 34 s | 30 s | 8 | $0.18 |
| v2 | gun-shop | done | 26 s | 17 s | 11 | $0.24 |
| v3 | bodyguards | done | 33 s | 48 s | 14 | $0.26 |
| v3 | skyscraper | done | 78 s | 47 s | 16 | $0.45 |
| v3 | fight | done | 31 s | 35 s | 14 | $0.36 |
| v3 | fast-car | request failed | 33 s | 37 s | 15 | $0.43 |
| v3 | car-drop | request failed; follow-up failed | 56 s | 32 s | 12 | $0.28 |
| v3 | suit | done | 60 s | 21 s | 18 | $0.58 |
| v3 | ramp | done | 34 s | 13 s | 10 | $0.23 |
| v3 | five-stars | done | 16 s | 16 s | 8 | $0.12 |
| v3 | gun-shop | done | 25 s | 18 s | 14 | $0.24 |
| v3 | dutch-truck | done | 62 s | 11 s | 13 | $0.36 |
| v3 | building-car-pink | done | 72 s | none | 10 | $0.36 |
| v3 | red-dress | follow-up failed | 43 s | 27 s | 20 | $0.56 |
| v3 | orbit-camera | done | 75 s | none | 8 | $0.21 |
| v3 | storm | done | 18 s | 13 s | 10 | $0.16 |
| v3 | empty-street | request failed | 44 s | 33 s | 9 | $0.18 |
| v3 | slow-motion | done | 17 s | 3 s | 5 | $0.08 |
| v3 | radio | done | 24 s | 7 s | 9 | $0.23 |
| v3 | co-op | done | 12 s | 19 s | 10 | $0.17 |
| v3 | cones | done | 18 s | 10 s | 9 | $0.14 |
| v3 | blow-up | done | 19 s | 21 s | 9 | $0.19 |
| v3 | peds-shake-hands | request: own geometry | 43 s | none | 6 | $0.14 |
| v3 | paint-street-pink | done | 48 s | none | 10 | $0.32 |
| v4 | beach | done | 21 s | 15 s | 12 | $0.30 |
| v4 | skyscraper | done | 31 s | 52 s | 11 | $0.34 |
| v4 | dancers | done | 31 s | 13 s | 11 | $0.27 |
| v4 | bodyguards | done | 22 s | 77 s | 17 | $0.50 |
| v4 | dog | done | 65 s | 16 s | 12 | $0.28 |
| v4 | dutch-truck | done | 38 s | 13 s | 11 | $0.23 |
| v4 | fight | done | 41 s | 53 s | 15 | $0.31 |
| v4 (wrong check) | red-dress | request failed | 23 s | 17 s | 13 | $0.24 |
| v4 | storm | done | 14 s | 10 s | 10 | $0.14 |
| v4 | portrait | done | 21 s | 26 s | 12 | $0.26 |
| v4 | talk | done | 229 s | 70 s | 17 | $0.41 |
| v4 | empty-street | done | 31 s | 26 s | 7 | $0.15 |
| v4 | suit | done | 54 s | 16 s | 16 | $0.60 |
| v4 | ramp | request: own geometry | 22 s | 9 s | 9 | $0.20 |
| v4 (wrong check) | film-driveby | follow-up failed | 30 s | 27 s | 9 | $0.22 |
| v4 (wrong check) | mission | request failed; follow-up failed | 85 s | 84 s | 20 | $0.57 |
| v4 | peds-shake-hands | done | 39 s | none | 6 | $0.13 |
| v4 | five-stars | done | 19 s | 32 s | 10 | $0.15 |
| v4 | helicopter | follow-up failed | 314 s | 53 s | 16 | $0.45 |
| v4 | cones | done | 18 s | 11 s | 9 | $0.16 |
| v4 (wrong check) | gun-shop | request failed | 30 s | 15 s | 14 | $0.30 |
| v4 | slow-motion | done | 15 s | 5 s | 5 | $0.08 |
| v4 | skyscraper | follow-up: own geometry | 38 s | 52 s | 11 | $0.31 |
| v4 | radio | done | 22 s | 7 s | 11 | $0.23 |
| v4 | building-car-pink | done | 90 s | none | 13 | $0.31 |
| v4 | orbit-camera | done | 53 s | none | 6 | $0.17 |
| v4 | blow-up | done | 28 s | 27 s | 9 | $0.24 |
| v4 | beach | done | 49 s | 22 s | 19 | $0.51 |
| v4 | dog | done | 144 s | 18 s | 14 | $0.30 |
| v4 | dancers | done | 51 s | 18 s | 12 | $0.24 |
| v4 | dutch-truck | done | 57 s | 8 s | 13 | $0.25 |
| v4 | red-dress | follow-up failed | 22 s | 22 s | 15 | $0.27 |
| v4 | talk | done | 50 s | 31 s | 12 | $0.23 |
| v4 | co-op | done | 11 s | 193 s | 23 | $0.44 |
| v4 | storm | done | 13 s | 12 s | 9 | $0.14 |
| v4 | paint-street-pink | done | 41 s | none | 8 | $0.18 |
| v4 | portrait | done | 17 s | 23 s | 14 | $0.29 |
| v4 | suit | done | 62 s | 20 s | 16 | $0.57 |
| v5 | helicopter | done | 370 s | 62 s | 16 | $0.47 |
| v5 | red-dress | done | 21 s | 17 s | 14 | $0.26 |
| v5 | ramp | done | 18 s | 9 s | 10 | $0.20 |
| v5 | helicopter | request failed; follow-up failed | 282 s | 46 s | 20 | $0.60 |
| v5 | ramp | done | 19 s | 9 s | 10 | $0.19 |
| v5 | skyscraper | done | 50 s | 36 s | 10 | $0.22 |
| v5 | skyscraper | done | 45 s | 32 s | 13 | $0.26 |
| v5 | red-dress | done | 22 s | 16 s | 13 | $0.24 |
| v5 | skyscraper | done | 38 s | 38 s | 15 | $0.41 |
| v5 | red-dress | done | 19 s | 16 s | 13 | $0.28 |
| v5 | helicopter | done | 291 s | 87 s | 18 | $0.43 |
| new1 | sniper | done | 21 s | 23 s | 13 | $0.31 |
| new1 | car-doors | done | 28 s | 14 s | 10 | $0.21 |
| new1 | flat-tyres | request failed | 36 s | 13 s | 12 | $0.26 |
| new1 | what-car | done | 29 s | none | 8 | $0.24 |
| new1 | money | request failed | 19 s | none | 6 | $0.15 |
| new1 | endless-sunset | done | 49 s | 16 s | 11 | $0.26 |
| new1 (wrong check) | boat | request failed | 81 s | none | 12 | $0.39 |
| new1 (wrong check) | hands-up | follow-up failed | 43 s | 49 s | 13 | $0.25 |
| new1 (wrong check) | limousine | follow-up failed | 44 s | 11 s | 14 | $0.42 |
| new1 | crate-wall | request: own geometry | 89 s | none | 10 | $0.38 |
| new1 | photo-tidy | done | 53 s | none | 12 | $0.41 |
| new1 | invincible | request: own loop; follow-up failed | 53 s | 70 s | 33 | $0.57 |
| new2 | fog | done | 27 s | 12 s | 11 | $0.32 |
| new2 | five-cars | done | 33 s | 10 s | 10 | $0.33 |
| new2 | jet | request: a question; request: own geometry; follow-up: own geometry | 28 s | 27 s | 13 | $0.36 |
| new2 | from-above | done | 51 s | none | 6 | $0.16 |
| new2 | remove-car | request: own geometry | 25 s | 19 s | 13 | $0.27 |
| new2 | partner | done | 37 s | 15 s | 15 | $0.33 |
| new2 | campfire | done | 82 s | none | 15 | $0.55 |
| new2 | guard-car | done | 39 s | 201 s | 18 | $0.43 |
| new2 (wrong check) | table-chairs | request: own geometry; follow-up failed | 61 s | 108 s | 29 | $1.25 |
| new2 | hanging-car | follow-up: own loop | 35 s | 18 s | 11 | $0.29 |
| new2 | panic | done | 174 s | none | 15 | $0.30 |
| new2 | armour | done | 45 s | none | 5 | $0.08 |
| new2 | table-chairs | request: own geometry | 61 s | 108 s | 29 | $1.25 |
| new2 | cone-roof | done | 43 s | 7 s | 9 | $0.27 |
| new2 | switch | done | 17 s | 5 s | 8 | $0.11 |
| new2 | race | request: own geometry | 130 s | 14 s | 11 | $0.54 |
| new2 | jet | request: own geometry; follow-up: own geometry | 55 s | 23 s | 18 | $0.41 |
| new2 | from-above | done | 34 s | none | 5 | $0.11 |
| new2 | walk-video | request: own geometry; follow-up: own geometry | 135 s | 69 s | 20 | $0.81 |
| new2 | moon | request failed | 70 s | 15 s | 13 | $0.42 |
| new2 | partner | done | 28 s | 18 s | 13 | $0.29 |
| new2 | plate | request failed | 17 s | none | 6 | $0.11 |
| new2 | fog | done | 20 s | 12 s | 10 | $0.25 |
| new2 | five-cars | done | 40 s | 12 s | 11 | $0.33 |
| new2 | remove-car | request: own geometry | 21 s | 17 s | 12 | $0.24 |
| new2 | campfire | request: own geometry | 71 s | none | 12 | $0.43 |
| new2 | table-chairs | request: own geometry; follow-up failed | 57 s | 77 s | 28 | $1.09 |
| new2 | cone-roof | done | 41 s | 7 s | 9 | $0.32 |
| new2 | switch | done | 16 s | 9 s | 8 | $0.12 |
| new2 | panic | done | 124 s | none | 13 | $0.26 |
| new2 | jet | request: own geometry; follow-up: own geometry | 30 s | 21 s | 15 | $0.36 |
| new2 | from-above | done | 43 s | none | 5 | $0.14 |
| new2 | partner | done | 46 s | 15 s | 11 | $0.28 |
| new2 | race | request: own geometry | 138 s | 39 s | 19 | $0.67 |
| new2 | guard-car | done | 29 s | 303 s | 16 | $0.46 |
| new2 | table-chairs | done | 61 s | 72 s | 25 | $1.06 |
| new2 | hanging-car | done | 41 s | 23 s | 11 | $0.23 |
| new2 | moon | request failed | 72 s | 20 s | 13 | $0.48 |
| new2 | armour | done | 66 s | none | 5 | $0.06 |
| new2 | fog | done | 40 s | 14 s | 14 | $0.31 |
| new2 | cone-roof | done | 43 s | 5 s | 9 | $0.28 |
| new2 | remove-car | request: own geometry; follow-up failed | 26 s | 14 s | 14 | $0.26 |
| new2 | switch | done | 17 s | 6 s | 8 | $0.11 |
| new2 | campfire | request: own geometry | 71 s | none | 11 | $0.44 |
| new2 | walk-video | request: own geometry; follow-up: own geometry | 138 s | 83 s | 19 | $0.79 |
| new2 | plate | request failed | 20 s | none | 6 | $0.10 |
| new2 | five-cars | done | 36 s | 10 s | 10 | $0.34 |
| new2 | panic | done | 113 s | none | 12 | $0.29 |
| new2 | race | request: own geometry; follow-up failed | 117 s | 49 s | 13 | $0.54 |
| new2 | guard-car | done | 36 s | 174 s | 19 | $0.54 |
| new2 | moon | request failed; the follow-up did not run | 71 s | – | 15 | $0.51 |
| new2 | hanging-car | done | 35 s | 12 s | 10 | $0.22 |
| new2 | armour | done | 30 s | none | 5 | $0.06 |
| new2 | walk-video | request: own geometry; follow-up: own geometry | 183 s | 80 s | 24 | $1.01 |
| new2 | plate | request failed | 15 s | none | 6 | $0.12 |
| final | bicycle | done | 16 s | none | 7 | $0.12 |
| final | crocodile | done | 33 s | none | 8 | $0.22 |
| final | flip-car | request failed; follow-up failed | 42 s | 18 s | 14 | $0.42 |
| final | valet | done | 114 s | none | 11 | $0.23 |
| final | jump-heals | done | 77 s | none | 9 | $0.21 |
| final | how-much | done | 20 s | none | 8 | $0.19 |
| final (wrong check) | run-fast | request failed | 16 s | 21 s | 8 | $0.15 |
| final | trunk | request failed | 116 s | none | 13 | $0.48 |
| final | there-and-back | done | 24 s | 9 s | 8 | $0.20 |
| final | into-shop | request failed | 62 s | none | 12 | $0.21 |
| final | crocodile | done | 30 s | none | 10 | $0.19 |
| final | valet | done | 97 s | none | 7 | $0.19 |
| final | how-much | done | 25 s | none | 8 | $0.18 |
| final (wrong check) | run-fast | request failed; request: a question | 8 s | 19 s | 9 | $0.17 |
| final | trunk | done | 44 s | none | 8 | $0.19 |
| final | there-and-back | done | 19 s | 10 s | 9 | $0.18 |
| final | into-shop | request failed | 54 s | none | 9 | $0.16 |
| final | knock-out | done | 41 s | none | 8 | $0.18 |
| final | pink-cars | done | 47 s | none | 10 | $0.23 |
| final | roadblock | request: own geometry | 72 s | none | 7 | $0.31 |
| final | jump-heals | done | 51 s | none | 7 | $0.15 |
| final | burning-hay | done | 53 s | none | 10 | $0.24 |
| final | bicycle | done | 18 s | none | 9 | $0.13 |
| final | flip-car | follow-up failed; follow-up: own geometry | 43 s | 17 s | 11 | $0.33 |
| final | pink-cars | done | 42 s | none | 11 | $0.29 |
| final | roadblock | request failed; request: own geometry | 76 s | none | 9 | $0.37 |
| final | burning-hay | request: own geometry | 46 s | none | 8 | $0.25 |
| final | knock-out | done | 33 s | none | 7 | $0.19 |
| new1 | boat | done | 81 s | none | 12 | $0.39 |
| new1 | hands-up | done | 43 s | 52 s | 13 | $0.25 |
| new1 | limousine | done | 47 s | 12 s | 14 | $0.42 |

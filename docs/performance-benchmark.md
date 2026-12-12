# Allocation performance benchmark

Node: v24.15.0
OS: Windows_NT 10.0.22621 (win32 x64)
CPU: 11th Gen Intel(R) Core(TM) i3-1115G4 @ 3.00GHz (4 logical cores)
Total RAM: 7.79 GiB
Date: 2026-12-12T10:18:45.864Z

| Scenario | Strategy | Runs | Min ms | Median ms | Max ms | Filled | Vacant |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| typical | Fair Distribution | 5 | 5.02 | 5.47 | 9.79 | 180 | 0 |
| typical | Least Duties First | 5 | 5.38 | 5.93 | 10.05 | 180 | 0 |
| shortage | Fair Distribution | 5 | 21.21 | 26.85 | 32.99 | 55 | 125 |
| shortage | Least Duties First | 5 | 18.83 | 22.29 | 43.37 | 55 | 125 |
| ample | Fair Distribution | 5 | 4.76 | 4.95 | 7.46 | 180 | 0 |
| ample | Least Duties First | 5 | 4.88 | 5.13 | 7.62 | 180 | 0 |

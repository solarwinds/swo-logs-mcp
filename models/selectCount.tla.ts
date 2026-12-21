import { selectCount } from '../src/core/format.js';

type Size = 1 | 3 | 5;

let fetched = -1;
let budget = 0;
let count = 0;
let countSize = 0;

export const step = (
  nextFetched: 0 | 1 | 2 | 3 | 4,
  nextBudget: 2 | 4 | 6,
  sizes: [Size, Size, Size, Size],
  eventSizes: [Size, Size, Size]
) => {
  if (fetched !== -1) return;
  const size = (n: number) => sizes[n - 1] ?? 0;
  fetched = nextFetched;
  budget = nextBudget;
  count = selectCount(fetched, budget, size, index => eventSizes[index] ?? 0);
  countSize = size(count);
};

export const zeroWhenEmpty = () => fetched !== 0 || count === 0;
export const inRange = () => fetched < 1 || (count >= 1 && count <= fetched);
export const fitsUnlessOne = () => fetched < 1 || countSize <= budget || count === 1;

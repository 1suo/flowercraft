import { VF3 } from './src/flower/vf3.js';

const g1 = {
  nodes: [{id: 0}, {id: 1}],
  links: [{source: 0, target: 1}]
};

const g2 = {
  nodes: [{id: 10}, {id: 11}, {id: 12}],
  links: [{source: 10, target: 11}, {source: 11, target: 12}]
};

const vf3 = new VF3(g1, g2);
const solutions = vf3.solve();

console.log("Solutions found:", solutions.length);
solutions.forEach((s, i) => {
  console.log(`Solution ${i + 1}:`, Object.fromEntries(s));
});

if (solutions.length === 2) {
  console.log("SUCCESS: Found 2 matches (0->10, 1->11) and (0->11, 1->12)");
} else {
  console.log("FAILURE: Expected 2 matches, found " + solutions.length);
}

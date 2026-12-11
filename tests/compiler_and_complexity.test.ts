import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSyntax, transpilePythonToExecutable, evaluateCodeSubmission, parseTestInputs } from '../lib/codeEvaluator.ts';
import { analyzeComplexity, normalizeComplexity } from '../lib/complexityAnalyzer.ts';
import {
  generateDynamicPracticeProblem,
  generateSimilarTopicPracticeProblem,
  matchTemplateKey,
} from '../services/practiceProblemGenerator.ts';

test('syntax validator detects valid and broken code', () => {
  // Valid Python
  const validPy = `class Solution:\n    def solve(self, nums):\n        return sum(nums)`;
  assert.equal(checkSyntax(validPy, 'python').valid, true);

  // Unclosed bracket
  const brokenBracket = `class Solution:\n    def solve(self, nums):\n        return [nums[0]`;
  const res1 = checkSyntax(brokenBracket, 'python');
  assert.equal(res1.valid, false);
  assert.ok(res1.error?.includes('Unclosed bracket'));

  // Missing colon in python
  const missingColon = `class Solution:\n    def solve(self, nums)\n        return 0`;
  const res2 = checkSyntax(missingColon, 'python');
  assert.equal(res2.valid, false);
  assert.ok(res2.error?.includes("Missing colon ':'"));
});

test('test input parser handles varied formats', () => {
  // Key=value format
  const parsed1 = parseTestInputs('nums = [2, 7, 11, 15], target = 9');
  assert.deepEqual(parsed1, [[2, 7, 11, 15], 9]);

  // JSON Array
  const parsed2 = parseTestInputs('[1, 2, 3]');
  assert.deepEqual(parsed2, [[1, 2, 3]]);

  // Multiple comma values
  const parsed3 = parseTestInputs('n = 3');
  assert.deepEqual(parsed3, [3]);
});

test('code evaluator verifies correct solutions as accepted', () => {
  const correctTwoSum = `class Solution:
    def findTargetPair(self, nums: list[int], target: int) -> list[int]:
        seen = {}
        for i, num in enumerate(nums):
            diff = target - num
            if diff in seen:
                return [seen[diff], i]
            seen[num] = i
        return []`;

  const tests = [
    { input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' },
    { input: 'nums = [3, 2, 4], target = 6', expectedOutput: '[1, 2]' },
  ];

  const result = evaluateCodeSubmission({
    language: 'python',
    sourceCode: correctTwoSum,
    tests,
  });

  assert.equal(result.status, 'accepted');
  assert.equal(result.testsPassed, 2);
  assert.equal(result.testsTotal, 2);
});

test('code evaluator rejects incorrect solutions with wrong_answer', () => {
  const wrongTwoSum = `class Solution:
    def findTargetPair(self, nums: list[int], target: int) -> list[int]:
        return [0, 0]`;

  const tests = [
    { input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' },
    { input: 'nums = [3, 2, 4], target = 6', expectedOutput: '[1, 2]' },
  ];

  const result = evaluateCodeSubmission({
    language: 'python',
    sourceCode: wrongTwoSum,
    tests,
  });

  assert.equal(result.status, 'wrong_answer');
  assert.equal(result.testsPassed, 0);
  assert.ok(result.failureSummary?.includes('failed'));
});

test('code evaluator catches infinite loops with time_limit', () => {
  const infiniteLoop = `class Solution:
    def solve(self, nums):
        while True:
            pass
        return 0`;

  const tests = [
    { input: 'nums = [1, 2]', expectedOutput: '0' },
  ];

  const result = evaluateCodeSubmission({
    language: 'python',
    sourceCode: infiniteLoop,
    tests,
  });

  assert.equal(result.status, 'time_limit');
  assert.equal(result.testsPassed, 0);
});

test('complexity analyzer accurately detects Time & Space Big-O', () => {
  // 1. O(N) Time, O(N) Space (Hash Map Two Sum)
  const onePassHashMap = `class Solution:
    def twoSum(self, nums, target):
        seen = {}
        for i, num in enumerate(nums):
            if target - num in seen:
                return [seen[target - num], i]
            seen[num] = i
        return []`;

  const c1 = analyzeComplexity(onePassHashMap, 'python', 'O(n)', 'O(n)');
  assert.equal(c1.detectedTimeComplexity, 'O(N)');
  assert.equal(c1.detectedSpaceComplexity, 'O(N)');
  assert.equal(c1.isOptimalTime, true);

  // 2. O(N^2) Nested Loops Time
  const nestedLoops = `class Solution:
    def twoSum(self, nums, target):
        for i in range(len(nums)):
            for j in range(i + 1, len(nums)):
                if nums[i] + nums[j] == target:
                    return [i, j]
        return []`;

  const c2 = analyzeComplexity(nestedLoops, 'python', 'O(n)', 'O(1)');
  assert.equal(c2.detectedTimeComplexity, 'O(N²)');
  assert.equal(c2.isOptimalTime, false);
  assert.ok(c2.timeComplexityFeedback.includes('nested loops'));

  // 3. O(log N) Binary Search
  const binarySearch = `class Solution:
    def search(self, nums, target):
        left, right = 0, len(nums) - 1
        while left <= right:
            mid = (left + right) // 2
            if nums[mid] == target:
                return mid
            elif nums[mid] < target:
                left = mid + 1
            else:
                right = mid - 1
        return -1`;

  const c3 = analyzeComplexity(binarySearch, 'python', 'O(log n)', 'O(1)');
  assert.equal(c3.detectedTimeComplexity, 'O(LOGN)');
  assert.equal(c3.isOptimalTime, true);

  // 4. O(V + E) Graph Kahn's Algorithm
  const graphTopo = `class Solution:
    def canFinish(self, numCourses, prerequisites):
        adj = [[] for _ in range(numCourses)]
        indegree = [0] * numCourses
        for dest, src in prerequisites:
            adj[src].append(dest)
            indegree[dest] += 1
        return True`;

  const c4 = analyzeComplexity(graphTopo, 'python', 'O(V + E)', 'O(V + E)');
  assert.equal(c4.detectedTimeComplexity, 'O(V+E)');
  assert.equal(c4.detectedSpaceComplexity, 'O(V+E)');
});

test('practice problem generator produces valid problems across DSA patterns', () => {
  // Test generator for different topics
  const topics = [
    { name: 'Two Sum', topic: 'Arrays', expectedKey: 'two_sum' },
    { name: 'Longest Substring', topic: 'Strings', expectedKey: 'sliding_window' },
    { name: 'Valid Parentheses', topic: 'Stack', expectedKey: 'valid_parentheses' },
    { name: 'Search Rotated', topic: 'Binary Search', expectedKey: 'binary_search' },
    { name: 'Course Schedule', topic: 'Graphs', expectedKey: 'graphs' },
    { name: 'Climbing Stairs', topic: 'Dynamic Programming', expectedKey: 'dynamic_programming' },
    { name: 'Merge Intervals', topic: 'Intervals', expectedKey: 'intervals' },
    { name: 'Single Number', topic: 'Bit Manipulation', expectedKey: 'bit_manipulation' },
    { name: 'Permutations', topic: 'Array', subtopic: 'Backtracking', expectedKey: 'backtracking' },
    { name: 'Maximum Level Sum of a Binary Tree', topic: 'Tree', expectedKey: 'trees' },
    { name: 'Merge Two Sorted Lists', topic: 'Linked List', expectedKey: 'linked_list' },
  ];

  for (const t of topics) {
    const key = matchTemplateKey(t.name, t.topic, '', (t as { subtopic?: string }).subtopic ?? '');
    assert.equal(key, t.expectedKey);

    const problem = generateDynamicPracticeProblem('rev-123', t);
    assert.ok(problem.title.length > 0);
    assert.ok(problem.statement.length > 0);
    assert.ok(problem.starterCode.python);
    assert.ok(problem.visibleTests.length >= 2);
    assert.ok(problem.hiddenTests.length >= 3);
    assert.ok(problem.expectedTimeComplexity);
    assert.ok(problem.expectedSpaceComplexity);
  }
});

test('preprocessed HF dataset prevents content mismatch across LeetCode problems', () => {
  const perm = generateDynamicPracticeProblem('rev-perm', {
    name: 'Permutations',
    topic: 'Array',
    subtopic: 'Backtracking',
    url: 'https://leetcode.com/problems/permutations',
  });
  assert.equal(perm.title, 'Permutations');
  assert.ok(perm.statement.toLowerCase().includes('permutations'));
  assert.ok(perm.starterCode.python?.includes('def permute'));
  assert.ok(perm.constraints.some(c => c.includes('-10 <= nums[i] <= 10')));
  assert.ok(perm.examples.length >= 2);
  assert.ok((perm.referenceSolutions?.python?.length ?? 0) > 20);

  const zigzag = generateDynamicPracticeProblem('rev-zz', {
    name: 'Zigzag Conversion',
    topic: 'String',
    url: 'https://leetcode.com/problems/zigzag-conversion',
  });
  assert.equal(zigzag.title, 'Zigzag Conversion');
  assert.ok(zigzag.statement.includes('PAYPALISHIRING'));
  assert.ok(zigzag.starterCode.python?.includes('def convert'));

  const threesum = generateDynamicPracticeProblem('rev-3sum', {
    name: '3Sum',
    topic: 'Array',
    url: 'https://leetcode.com/problems/3sum',
  });
  assert.equal(threesum.title, '3Sum');
  assert.ok(threesum.starterCode.python?.includes('def threeSum'));
});

test('multiline python def header passes checkSyntax and captures print stdout', () => {
  const multilinePy = `class Solution:
    def twoSum(
        self,
        nums,
        target
    ):
        print("checking", target)
        seen = {}
        for i, n in enumerate(nums):
            diff = target - n
            if diff in seen:
                return [seen[diff], i]
            seen[n] = i
        return []`;

  assert.equal(checkSyntax(multilinePy, 'python').valid, true);
  const res = evaluateCodeSubmission({
    language: 'python',
    sourceCode: multilinePy,
    tests: [{ input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' }],
  });
  assert.equal(res.status, 'accepted');
  assert.ok(res.compilerOutput.includes('stdout: checking 9'));
});

test('local C++ and Java transpiler compiles and runs DSA solutions', () => {
  const cppCode = `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < nums.size(); i++) {
            int diff = target - nums[i];
            if (seen.has(diff)) {
                return {seen.get(diff), i};
            }
            seen.set(nums[i], i);
        }
        return {};
    }
};`;

  // Note: JS object literal `{a, b}` isn't an array in C++, so test standard array return:
  const cppArrCode = `class Solution {
public:
    int maxProfit(vector<int>& prices) {
        int minP = INT_MAX;
        int best = 0;
        for (int p : prices) {
            minP = min(minP, p);
            best = max(best, p - minP);
        }
        return best;
    }
};`;

  const cppRes = evaluateCodeSubmission({
    language: 'cpp',
    sourceCode: cppArrCode,
    tests: [{ input: 'prices = [7, 1, 5, 3, 6, 4]', expectedOutput: '5' }],
  });
  assert.equal(cppRes.status, 'accepted');

  const javaCode = `class Solution {
    public int maxProfit(int[] prices) {
        int minP = Integer.MAX_VALUE;
        int best = 0;
        for (int p : prices) {
            minP = Math.min(minP, p);
            best = Math.max(best, p - minP);
        }
        return best;
    }
}`;

  const javaRes = evaluateCodeSubmission({
    language: 'java',
    sourceCode: javaCode,
    tests: [{ input: 'prices = [7, 1, 5, 3, 6, 4]', expectedOutput: '5' }],
  });
  assert.equal(javaRes.status, 'accepted');
  void cppCode;
});

test('Python if/else scoping, set(), in operator, dict.get(), and imports run without runtime errors', () => {
  const pyCode = `from collections import Counter
class Solution:
    def containsDuplicateOrSum(self, nums):
        seen = set()
        freq = {}
        for x in nums:
            if x in seen:
                ans = True
            else:
                ans = False
            seen.add(x)
            freq[x] = freq.get(x, 0) + 1
        return ans`;

  const res = evaluateCodeSubmission({
    language: 'python',
    sourceCode: pyCode,
    tests: [
      { input: 'nums = [1, 2, 3, 1]', expectedOutput: 'True' },
      { input: 'nums = [1, 2, 3, 4]', expectedOutput: 'False' },
    ],
  });
  assert.equal(res.status, 'accepted', res.compilerOutput);

  // C++ unordered_map bracket indexing + count() + brace return
  const cppTwoSum = `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < nums.size(); i++) {
            int diff = target - nums[i];
            if (seen.count(diff)) {
                return {seen[diff], i};
            }
            seen[nums[i]] = i;
        }
        return {};
    }
};`;

  const cppRes = evaluateCodeSubmission({
    language: 'cpp',
    sourceCode: cppTwoSum,
    tests: [{ input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' }],
  });
  assert.equal(cppRes.status, 'accepted', cppRes.compilerOutput);
});

test('generateSimilarTopicPracticeProblem selects an unsolved similar problem in the same topic', () => {
  const practice = generateSimilarTopicPracticeProblem(
    'rev-sim-1',
    {
      name: 'Two Sum',
      topic: 'Array',
      subtopic: 'Hash Table',
      difficulty: 'Easy',
      url: 'https://leetcode.com/problems/two-sum',
    },
    {
      excludeNames: ['Two Sum'],
      excludeUrls: ['https://leetcode.com/problems/two-sum'],
      revisionNumber: 1,
    }
  );

  assert.notEqual(practice.title, 'Two Sum');
  assert.ok(practice.statement.length > 20);
  assert.ok(practice.visibleTests.length >= 1);
  assert.equal(practice.basedOnProblem, 'Two Sum');
});

test('Python expression-before-in, deep array == equality, and C++ integer division pass', () => {
  const twoSumExprIn = `class Solution:
    def twoSum(self, nums, target):
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []`;
  assert.equal(
    evaluateCodeSubmission({
      language: 'python',
      sourceCode: twoSumExprIn,
      tests: [{ input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' }],
    }).status,
    'accepted'
  );

  const anagram = `class Solution:
    def isAnagram(self, s: str, t: str) -> bool:
        return sorted(s) == sorted(t)`;
  assert.equal(
    evaluateCodeSubmission({
      language: 'python',
      sourceCode: anagram,
      tests: [{ input: 's = "anagram", t = "nagaram"', expectedOutput: 'true' }],
    }).status,
    'accepted'
  );

  const cppBSearch = `class Solution {
public:
    int search(vector<int>& nums, int target) {
        int l = 0, r = nums.size() - 1;
        while (l <= r) {
            int mid = l + (r - l) / 2;
            if (nums[mid] == target) return mid;
            if (nums[mid] < target) l = mid + 1;
            else r = mid - 1;
        }
        return -1;
    }
};`;
  assert.equal(
    evaluateCodeSubmission({
      language: 'cpp',
      sourceCode: cppBSearch,
      tests: [{ input: 'nums = [-1,0,3,5,9,12], target = 9', expectedOutput: '4' }],
    }).status,
    'accepted'
  );
});

test('order-insensitive evaluation accepts valid reordered outputs while keeping ordered problems strict', () => {
  const reversedTwoSum = `class Solution:
    def twoSum(self, nums, target):
        return [1, 0]`;
  const res = evaluateCodeSubmission({
    language: 'python',
    sourceCode: reversedTwoSum,
    problemContext: 'Two Sum: Return indices in any order.',
    tests: [{ input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' }],
  });
  assert.equal(res.status, 'accepted');

  // Ordered problem must still reject wrong order
  const wrongOrder = evaluateCodeSubmission({
    language: 'python',
    sourceCode: reversedTwoSum,
    problemContext: 'Sort Colors: Return the array sorted in ascending order.',
    tests: [{ input: 'nums = [0, 1]', expectedOutput: '[0, 1]' }],
  });
  assert.equal(wrongOrder.status, 'wrong_answer');
});

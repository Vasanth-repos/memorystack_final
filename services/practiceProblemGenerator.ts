import type { PracticeProblem } from '../types/revision';
import type { SupportedLanguage } from '../types/problem';
import { findLeetCodeDetail, findSimilarUnsolvedLeetCodeDetail } from '../lib/leetcodeDetailsLookup.ts';
import { isOrderInsensitiveProblem } from '../lib/codeEvaluator.ts';

export interface GeneratedJudgeData {
  practiceProblemId: string;
  expectedTimeComplexity: string;
  expectedSpaceComplexity: string;
  visibleTests: Array<{ input: string; expectedOutput: string }>;
  hiddenTests: Array<{ input: string; expectedOutput: string }>;
  checkerType: 'exact' | 'trimmed' | 'token' | 'float_tolerance' | 'unordered';
  referenceSolutions: Record<SupportedLanguage, string>;
}

export interface PracticeProblemWithJudge extends PracticeProblem {
  expectedTimeComplexity: string;
  expectedSpaceComplexity: string;
  visibleTests: Array<{ input: string; expectedOutput: string }>;
  hiddenTests: Array<{ input: string; expectedOutput: string }>;
  checkerType?: 'exact' | 'trimmed' | 'token' | 'float_tolerance' | 'unordered';
  referenceSolutions?: Record<SupportedLanguage, string>;
}

/**
 * Pre-defined rich algorithmic problem templates for all DSA topics
 */
const DSA_TEMPLATES: Record<string, (revisionId: string) => PracticeProblemWithJudge> = {
  // 1. Arrays & Hashing - Complement Lookup / Two Sum
  'two_sum': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Target Pair Offset',
    statement:
      'Given an integer array nums and an integer target, return the 0-based indices of the two numbers such that they add up to target. You may assume that each input has exactly one valid solution, and you may not use the same element twice. Return the indices in ascending order [i, j].',
    difficulty: 'Easy',
    topic: 'Arrays',
    subtopic: 'Hashing',
    pattern: 'Complement Lookup',
    inputFormat: 'nums = [2, 7, 11, 15], target = 9',
    outputFormat: '[0, 1]',
    constraints: [
      '2 <= nums.length <= 10^4',
      '-10^9 <= nums[i] <= 10^9',
      '-10^9 <= target <= 10^9',
      'Exactly one valid answer exists',
    ],
    examples: [
      { input: 'nums = [2, 7, 11, 15], target = 9', output: '[0, 1]', explanation: 'nums[0] + nums[1] = 2 + 7 = 9.' },
      { input: 'nums = [3, 2, 4], target = 6', output: '[1, 2]', explanation: 'nums[1] + nums[2] = 2 + 4 = 6.' },
      { input: 'nums = [3, 3], target = 6', output: '[0, 1]', explanation: 'nums[0] + nums[1] = 3 + 3 = 6.' },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(n)',
    starterCode: {
      python: `class Solution:\n    def findTargetPair(self, nums: list[int], target: int) -> list[int]:\n        # Write your code here\n        return []`,
      cpp: `#include <vector>\n#include <unordered_map>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<int> findTargetPair(vector<int>& nums, int target) {\n        // Write your code here\n        return {};\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public int[] findTargetPair(int[] nums, int target) {\n        // Write your code here\n        return new int[]{};\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'nums = [2, 7, 11, 15], target = 9', expectedOutput: '[0, 1]' },
      { input: 'nums = [3, 2, 4], target = 6', expectedOutput: '[1, 2]' },
      { input: 'nums = [3, 3], target = 6', expectedOutput: '[0, 1]' },
    ],
    hiddenTests: [
      { input: 'nums = [1, 5, 8, 13, 19], target = 20', expectedOutput: '[0, 4]' },
      { input: 'nums = [-3, 4, 3, 90], target = 0', expectedOutput: '[0, 2]' },
      { input: 'nums = [0, 4, 3, 0], target = 0', expectedOutput: '[0, 3]' },
      { input: 'nums = [100, 200, 350, 410, 500], target = 700', expectedOutput: '[1, 4]' },
      { input: 'nums = [-10, -5, -2, -1], target = -7', expectedOutput: '[1, 2]' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def findTargetPair(self, nums: list[int], target: int) -> list[int]:\n        seen = {}\n        for i, num in enumerate(nums):\n            diff = target - num\n            if diff in seen:\n                return [seen[diff], i]\n            seen[num] = i\n        return []`,
      cpp: '',
      java: '',
    },
  }),

  // 2. Two Pointers / Sliding Window - Longest Substring
  'sliding_window': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Longest Non-Repeating Substring Length',
    statement:
      'Given a string s, find the length of the longest substring without repeating characters using the dynamic sliding window technique.',
    difficulty: 'Medium',
    topic: 'Strings',
    subtopic: 'Sliding Window',
    pattern: 'Variable Size Window',
    inputFormat: 's = "abcabcbb"',
    outputFormat: '3',
    constraints: ['0 <= s.length <= 5 * 10^4', 's consists of English letters, digits, symbols and spaces.'],
    examples: [
      { input: 's = "abcabcbb"', output: '3', explanation: 'The answer is "abc", with length of 3.' },
      { input: 's = "bbbbb"', output: '1', explanation: 'The answer is "b", with length of 1.' },
      { input: 's = "pwwkew"', output: '3', explanation: 'The answer is "wke", with length of 3.' },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(n)',
    starterCode: {
      python: `class Solution:\n    def lengthOfLongestSubstring(self, s: str) -> int:\n        # Write your code here\n        return 0`,
      cpp: `#include <string>\n#include <unordered_map>\n#include <algorithm>\nusing namespace std;\n\nclass Solution {\npublic:\n    int lengthOfLongestSubstring(string s) {\n        // Write your code here\n        return 0;\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public int lengthOfLongestSubstring(String s) {\n        // Write your code here\n        return 0;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 's = "abcabcbb"', expectedOutput: '3' },
      { input: 's = "bbbbb"', expectedOutput: '1' },
      { input: 's = "pwwkew"', expectedOutput: '3' },
    ],
    hiddenTests: [
      { input: 's = ""', expectedOutput: '0' },
      { input: 's = " "', expectedOutput: '1' },
      { input: 's = "au"', expectedOutput: '2' },
      { input: 's = "dvdf"', expectedOutput: '3' },
      { input: 's = "tmmzuxt"', expectedOutput: '5' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def lengthOfLongestSubstring(self, s: str) -> int:\n        seen = {}\n        left = 0\n        max_len = 0\n        for right, ch in enumerate(s):\n            if ch in seen and seen[ch] >= left:\n                left = seen[ch] + 1\n            seen[ch] = right\n            max_len = max(max_len, right - left + 1)\n        return max_len`,
      cpp: '',
      java: '',
    },
  }),

  // 3. Stack - Valid Parentheses
  'valid_parentheses': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Valid Parentheses Bracket Validator',
    statement:
      'Given a string s containing just the characters "(", ")", "{", "}", "[" and "]", determine if the input string is valid. An input string is valid if open brackets are closed by the same type of brackets in correct order.',
    difficulty: 'Easy',
    topic: 'Stack',
    subtopic: 'Bracket Matching',
    pattern: 'LIFO Stack',
    inputFormat: 's = "()[]{}"',
    outputFormat: 'true',
    constraints: ['1 <= s.length <= 10^4', 's consists of parentheses only "()[]{}"'],
    examples: [
      { input: 's = "()"', output: 'true', explanation: 'Matching pair.' },
      { input: 's = "()[]{}"', output: 'true', explanation: 'All pairs properly match.' },
      { input: 's = "(]"', output: 'false', explanation: 'Mismatched brackets.' },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(n)',
    starterCode: {
      python: `class Solution:\n    def isValid(self, s: str) -> bool:\n        # Write your code here\n        return False`,
      cpp: `#include <string>\n#include <stack>\nusing namespace std;\n\nclass Solution {\npublic:\n    bool isValid(string s) {\n        // Write your code here\n        return false;\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public boolean isValid(String s) {\n        // Write your code here\n        return false;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 's = "()"', expectedOutput: 'true' },
      { input: 's = "()[]{}"', expectedOutput: 'true' },
      { input: 's = "(]"', expectedOutput: 'false' },
    ],
    hiddenTests: [
      { input: 's = "([)]"', expectedOutput: 'false' },
      { input: 's = "{[]}"', expectedOutput: 'true' },
      { input: 's = "((("', expectedOutput: 'false' },
      { input: 's = ")))"', expectedOutput: 'false' },
      { input: 's = "()[]{}[()]"', expectedOutput: 'true' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def isValid(self, s: str) -> bool:\n        stack = []\n        pairs = {')': '(', '}': '{', ']': '['}\n        for ch in s:\n            if ch in pairs:\n                if not stack or stack.pop() != pairs[ch]:\n                    return False\n            else:\n                stack.append(ch)\n        return len(stack) == 0`,
      cpp: '',
      java: '',
    },
  }),

  // 4. Binary Search
  'binary_search': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Rotated Sorted Array Search',
    statement:
      'Given an array of distinct integers nums sorted in ascending order (which has possibly been rotated at an unknown pivot index) and an integer target, return the index of target if it is in nums, or -1 if it is not.',
    difficulty: 'Medium',
    topic: 'Binary Search',
    subtopic: 'Rotated Array',
    pattern: 'Modified Binary Search',
    inputFormat: 'nums = [4, 5, 6, 7, 0, 1, 2], target = 0',
    outputFormat: '4',
    constraints: [
      '1 <= nums.length <= 5000',
      '-10^4 <= nums[i] <= 10^4',
      'All values of nums are unique',
      '-10^4 <= target <= 10^4',
    ],
    examples: [
      { input: 'nums = [4, 5, 6, 7, 0, 1, 2], target = 0', output: '4', explanation: 'Target 0 is found at index 4.' },
      { input: 'nums = [4, 5, 6, 7, 0, 1, 2], target = 3', output: '-1', explanation: 'Target 3 is not present in array.' },
      { input: 'nums = [1], target = 0', output: '-1', explanation: 'Target 0 is not in single-element array.' },
    ],
    expectedTimeComplexity: 'O(log n)',
    expectedSpaceComplexity: 'O(1)',
    starterCode: {
      python: `class Solution:\n    def search(self, nums: list[int], target: int) -> int:\n        # Write your code here\n        return -1`,
      cpp: `#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    int search(vector<int>& nums, int target) {\n        // Write your code here\n        return -1;\n    }\n};`,
      java: `class Solution {\n    public int search(int[] nums, int target) {\n        // Write your code here\n        return -1;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'nums = [4, 5, 6, 7, 0, 1, 2], target = 0', expectedOutput: '4' },
      { input: 'nums = [4, 5, 6, 7, 0, 1, 2], target = 3', expectedOutput: '-1' },
      { input: 'nums = [1], target = 0', expectedOutput: '-1' },
    ],
    hiddenTests: [
      { input: 'nums = [1], target = 1', expectedOutput: '0' },
      { input: 'nums = [1, 3], target = 3', expectedOutput: '1' },
      { input: 'nums = [3, 1], target = 1', expectedOutput: '1' },
      { input: 'nums = [5, 1, 3], target = 5', expectedOutput: '0' },
      { input: 'nums = [6, 7, 1, 2, 3, 4, 5], target = 3', expectedOutput: '4' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def search(self, nums: list[int], target: int) -> int:\n        left, right = 0, len(nums) - 1\n        while left <= right:\n            mid = (left + right) // 2\n            if nums[mid] == target:\n                return mid\n            if nums[left] <= nums[mid]:\n                if nums[left] <= target < nums[mid]:\n                    right = mid - 1\n                else:\n                    left = mid + 1\n            else:\n                if nums[mid] < target <= nums[right]:\n                    left = mid + 1\n                else:\n                    right = mid - 1\n        return -1`,
      cpp: '',
      java: '',
    },
  }),

  // 5. Dynamic Programming - Climbing Stairs / Coin Change
  'dynamic_programming': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Climbing Stairs Variation Pathways',
    statement:
      'You are climbing a staircase. It takes n steps to reach the top. Each time you can either climb 1 or 2 steps. In how many distinct ways can you climb to the top?',
    difficulty: 'Easy',
    topic: 'Dynamic Programming',
    subtopic: '1D DP',
    pattern: 'State Transition Fibonacci',
    inputFormat: 'n = 3',
    outputFormat: '3',
    constraints: ['1 <= n <= 45'],
    examples: [
      { input: 'n = 2', output: '2', explanation: 'There are two ways: 1 step + 1 step, or 2 steps.' },
      { input: 'n = 3', output: '3', explanation: 'There are three ways: 1+1+1, 1+2, or 2+1.' },
      { input: 'n = 4', output: '5', explanation: 'Five ways: 1+1+1+1, 1+1+2, 1+2+1, 2+1+1, 2+2.' },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(1)',
    starterCode: {
      python: `class Solution:\n    def climbStairs(self, n: int) -> int:\n        # Write your code here\n        return 0`,
      cpp: `class Solution {\npublic:\n    int climbStairs(int n) {\n        // Write your code here\n        return 0;\n    }\n};`,
      java: `class Solution {\n    public int climbStairs(int n) {\n        // Write your code here\n        return 0;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'n = 2', expectedOutput: '2' },
      { input: 'n = 3', expectedOutput: '3' },
      { input: 'n = 4', expectedOutput: '5' },
    ],
    hiddenTests: [
      { input: 'n = 1', expectedOutput: '1' },
      { input: 'n = 5', expectedOutput: '8' },
      { input: 'n = 6', expectedOutput: '13' },
      { input: 'n = 10', expectedOutput: '89' },
      { input: 'n = 20', expectedOutput: '10946' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def climbStairs(self, n: int) -> int:\n        if n <= 2:\n            return n\n        first, second = 1, 2\n        for _ in range(3, n + 1):\n            first, second = second, first + second\n        return second`,
      cpp: '',
      java: '',
    },
  }),

  // 6. Graphs & Topological Sort - Kahn's Algorithm
  'graphs': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Prerequisite Course Order Verification',
    statement:
      'There are numCourses labeled 0 to numCourses - 1. You are given an array prerequisites where prerequisites[i] = [a, b] indicates that course b must be completed before course a. Return true if you can finish all courses, otherwise return false.',
    difficulty: 'Medium',
    topic: 'Graphs',
    subtopic: 'Topological Sort',
    pattern: 'Kahn’s Algorithm',
    inputFormat: 'numCourses = 2, prerequisites = [[1, 0]]',
    outputFormat: 'true',
    constraints: [
      '1 <= numCourses <= 2000',
      '0 <= prerequisites.length <= 5000',
      'prerequisites[i].length == 2',
      'All prerequisite pairs are unique',
    ],
    examples: [
      { input: 'numCourses = 2, prerequisites = [[1, 0]]', output: 'true', explanation: 'Course 0 then course 1.' },
      { input: 'numCourses = 2, prerequisites = [[1, 0], [0, 1]]', output: 'false', explanation: 'A cycle exists.' },
    ],
    expectedTimeComplexity: 'O(V + E)',
    expectedSpaceComplexity: 'O(V + E)',
    starterCode: {
      python: `class Solution:\n    def canFinish(self, numCourses: int, prerequisites: list[list[int]]) -> bool:\n        # Write your code here\n        return False`,
      cpp: `#include <vector>\n#include <queue>\nusing namespace std;\n\nclass Solution {\npublic:\n    bool canFinish(int numCourses, vector<vector<int>>& prerequisites) {\n        // Write your code here\n        return false;\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public boolean canFinish(int numCourses, int[][] prerequisites) {\n        // Write your code here\n        return false;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'numCourses = 2, prerequisites = [[1, 0]]', expectedOutput: 'true' },
      { input: 'numCourses = 2, prerequisites = [[1, 0], [0, 1]]', expectedOutput: 'false' },
    ],
    hiddenTests: [
      { input: 'numCourses = 3, prerequisites = [[0, 1], [0, 2], [1, 2]]', expectedOutput: 'true' },
      { input: 'numCourses = 1, prerequisites = []', expectedOutput: 'true' },
      { input: 'numCourses = 4, prerequisites = [[1, 0], [2, 1], [3, 2], [1, 3]]', expectedOutput: 'false' },
      { input: 'numCourses = 4, prerequisites = [[1, 0], [2, 0], [3, 1], [3, 2]]', expectedOutput: 'true' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def canFinish(self, numCourses: int, prerequisites: list[list[int]]) -> bool:\n        adj = [[] for _ in range(numCourses)]\n        indegree = [0] * numCourses\n        for dest, src in prerequisites:\n            adj[src].append(dest)\n            indegree[dest] += 1\n        q = [i for i in range(numCourses) if indegree[i] == 0]\n        visited = 0\n        while q:\n            curr = q.pop(0)\n            visited += 1\n            for nxt in adj[curr]:\n                indegree[nxt] -= 1\n                if indegree[nxt] == 0:\n                    q.append(nxt)\n        return visited == numCourses`,
      cpp: '',
      java: '',
    },
  }),

  // 7. Greedy / Intervals - Merge Intervals
  'intervals': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Merge Overlapping Interval Ranges',
    statement:
      'Given an array of intervals where intervals[i] = [start, end], merge all overlapping intervals, and return an array of the non-overlapping intervals that cover all the intervals in the input.',
    difficulty: 'Medium',
    topic: 'Intervals',
    subtopic: 'Greedy Sorting',
    pattern: 'Interval Overlap',
    inputFormat: 'intervals = [[1, 3], [2, 6], [8, 10], [15, 18]]',
    outputFormat: '[[1, 6], [8, 10], [15, 18]]',
    constraints: ['1 <= intervals.length <= 10^4', 'intervals[i].length == 2', '0 <= start <= end <= 10^4'],
    examples: [
      { input: 'intervals = [[1, 3], [2, 6], [8, 10], [15, 18]]', output: '[[1, 6], [8, 10], [15, 18]]', explanation: 'Since [1, 3] and [2, 6] overlap, merge them into [1, 6].' },
      { input: 'intervals = [[1, 4], [4, 5]]', output: '[[1, 5]]', explanation: 'Intervals [1, 4] and [4, 5] touch at 4 and merge.' },
    ],
    expectedTimeComplexity: 'O(n log n)',
    expectedSpaceComplexity: 'O(n)',
    starterCode: {
      python: `class Solution:\n    def merge(self, intervals: list[list[int]]) -> list[list[int]]:\n        # Write your code here\n        return []`,
      cpp: `#include <vector>\n#include <algorithm>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<vector<int>> merge(vector<vector<int>>& intervals) {\n        // Write your code here\n        return {};\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public int[][] merge(int[][] intervals) {\n        // Write your code here\n        return new int[][]{};\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'intervals = [[1, 3], [2, 6], [8, 10], [15, 18]]', expectedOutput: '[[1, 6], [8, 10], [15, 18]]' },
      { input: 'intervals = [[1, 4], [4, 5]]', expectedOutput: '[[1, 5]]' },
    ],
    hiddenTests: [
      { input: 'intervals = [[1, 4], [0, 4]]', expectedOutput: '[[0, 4]]' },
      { input: 'intervals = [[1, 4], [2, 3]]', expectedOutput: '[[1, 4]]' },
      { input: 'intervals = [[1, 2]]', expectedOutput: '[[1, 2]]' },
      { input: 'intervals = [[1, 10], [2, 3], [4, 5], [6, 7], [8, 9]]', expectedOutput: '[[1, 10]]' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def merge(self, intervals: list[list[int]]) -> list[list[int]]:\n        intervals.sort(key=lambda x: x[0])\n        merged = []\n        for interval in intervals:\n            if not merged or merged[-1][1] < interval[0]:\n                merged.append(interval)\n            else:\n                merged[-1][1] = max(merged[-1][1], interval[1])\n        return merged`,
      cpp: '',
      java: '',
    },
  }),

  // 8. Bit Manipulation - Single Number
  'bit_manipulation': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Single Non-Duplicate Number',
    statement:
      'Given a non-empty array of integers nums, every element appears twice except for one. Find that single one with linear runtime complexity and in-place constant extra space.',
    difficulty: 'Easy',
    topic: 'Bit Manipulation',
    subtopic: 'XOR',
    pattern: 'Bitwise XOR',
    inputFormat: 'nums = [4, 1, 2, 1, 2]',
    outputFormat: '4',
    constraints: ['1 <= nums.length <= 3 * 10^4', '-3 * 10^4 <= nums[i] <= 3 * 10^4', 'Each element appears twice except one.'],
    examples: [
      { input: 'nums = [2, 2, 1]', output: '1', explanation: '2 XOR 2 cancels to 0, leaving 1.' },
      { input: 'nums = [4, 1, 2, 1, 2]', output: '4', explanation: '4 is unique.' },
      { input: 'nums = [1]', output: '1', explanation: 'Single element is unique.' },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(1)',
    starterCode: {
      python: `class Solution:\n    def singleNumber(self, nums: list[int]) -> int:\n        # Write your code here\n        return 0`,
      cpp: `#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    int singleNumber(vector<int>& nums) {\n        // Write your code here\n        return 0;\n    }\n};`,
      java: `class Solution {\n    public int singleNumber(int[] nums) {\n        // Write your code here\n        return 0;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'nums = [2, 2, 1]', expectedOutput: '1' },
      { input: 'nums = [4, 1, 2, 1, 2]', expectedOutput: '4' },
      { input: 'nums = [1]', expectedOutput: '1' },
    ],
    hiddenTests: [
      { input: 'nums = [-1, -1, -2]', expectedOutput: '-2' },
      { input: 'nums = [9, 3, 9, 3, 5, 7, 7]', expectedOutput: '5' },
      { input: 'nums = [100, 200, 100]', expectedOutput: '200' },
      { input: 'nums = [0, 1, 0]', expectedOutput: '1' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def singleNumber(self, nums: list[int]) -> int:\n        res = 0\n        for n in nums:\n            res ^= n\n        return res`,
      cpp: '',
      java: '',
    },
  }),

  // 9. Backtracking - Permutations
  'backtracking': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Generate All Array Permutations',
    statement:
      'Given an array nums of distinct integers, return all possible permutations in lexicographic backtracking order. You must explore choices recursively using a visited tracker and backtrack after each branch.',
    difficulty: 'Medium',
    topic: 'Backtracking',
    subtopic: 'Permutations',
    pattern: 'Decision Tree DFS',
    inputFormat: 'nums = [1, 2, 3]',
    outputFormat: '[[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]',
    constraints: [
      '1 <= nums.length <= 6',
      '-10 <= nums[i] <= 10',
      'All integers of nums are unique.',
    ],
    examples: [
      {
        input: 'nums = [1, 2, 3]',
        output: '[[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]',
        explanation: 'All 3! = 6 permutations generated in DFS order.',
      },
      {
        input: 'nums = [0, 1]',
        output: '[[0, 1], [1, 0]]',
        explanation: 'All 2! = 2 permutations.',
      },
      {
        input: 'nums = [1]',
        output: '[[1]]',
        explanation: 'Single element has 1 permutation.',
      },
    ],
    expectedTimeComplexity: 'O(n!)',
    expectedSpaceComplexity: 'O(n)',
    starterCode: {
      python: `class Solution:\n    def permute(self, nums: list[int]) -> list[list[int]]:\n        # Write your code here\n        return []`,
      cpp: `#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<vector<int>> permute(vector<int>& nums) {\n        // Write your code here\n        return {};\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public List<List<Integer>> permute(int[] nums) {\n        // Write your code here\n        return new ArrayList<>();\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      {
        input: 'nums = [1, 2, 3]',
        expectedOutput: '[[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]',
      },
      { input: 'nums = [0, 1]', expectedOutput: '[[0, 1], [1, 0]]' },
      { input: 'nums = [1]', expectedOutput: '[[1]]' },
    ],
    hiddenTests: [
      { input: 'nums = [5]', expectedOutput: '[[5]]' },
      { input: 'nums = [2, 4]', expectedOutput: '[[2, 4], [4, 2]]' },
      { input: 'nums = [-1, 0, 1]', expectedOutput: '[[-1, 0, 1], [-1, 1, 0], [0, -1, 1], [0, 1, -1], [1, -1, 0], [1, 0, -1]]' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def permute(self, nums: list[int]) -> list[list[int]]:\n        res = []\n        used = [False] * len(nums)\n        path = []\n        def backtrack():\n            if len(path) == len(nums):\n                res.append(path[:])\n                return\n            for i in range(len(nums)):\n                if not used[i]:\n                    used[i] = True\n                    path.append(nums[i])\n                    backtrack()\n                    path.pop()\n                    used[i] = False\n        backtrack()\n        return res`,
      cpp: '',
      java: '',
    },
  }),

  // 10. Trees - Level Order Maximum Level Sum
  'trees': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Maximum Binary Tree Level Sum',
    statement:
      'Given the nodes of a binary tree grouped level by level as levels (where levels[0] is level 1 at the root), return the smallest 1-based level number whose node values have the maximum sum.',
    difficulty: 'Medium',
    topic: 'Trees',
    subtopic: 'BFS Level Order',
    pattern: 'Level Traversal',
    inputFormat: 'levels = [[1], [7, 0], [7, -8]]',
    outputFormat: '2',
    constraints: ['1 <= levels.length <= 10^4', '-10^5 <= node.val <= 10^5'],
    examples: [
      {
        input: 'levels = [[1], [7, 0], [7, -8]]',
        output: '2',
        explanation: 'Level 1 sum = 1, Level 2 sum = 7, Level 3 sum = -1. Max is at level 2.',
      },
      {
        input: 'levels = [[989], [10250], [98693, -89388], [-32127]]',
        output: '2',
        explanation: 'Level 2 has sum 10250, the maximum across all levels.',
      },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(1)',
    starterCode: {
      python: `class Solution:\n    def maxLevelSum(self, levels: list[list[int]]) -> int:\n        # Write your code here\n        return 1`,
      cpp: `#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    int maxLevelSum(vector<vector<int>>& levels) {\n        // Write your code here\n        return 1;\n    }\n};`,
      java: `import java.util.*;\n\nclass Solution {\n    public int maxLevelSum(int[][] levels) {\n        // Write your code here\n        return 1;\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'levels = [[1], [7, 0], [7, -8]]', expectedOutput: '2' },
      { input: 'levels = [[989], [10250], [98693, -89388], [-32127]]', expectedOutput: '2' },
    ],
    hiddenTests: [
      { input: 'levels = [[5]]', expectedOutput: '1' },
      { input: 'levels = [[-10], [-5, -5], [-2, -3, -4]]', expectedOutput: '3' },
      { input: 'levels = [[10], [5, 5], [1, 2, 3]]', expectedOutput: '1' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def maxLevelSum(self, levels: list[list[int]]) -> int:\n        best_sum = float('-inf')\n        best_level = 1\n        for i, level in enumerate(levels):\n            level_sum = sum(level)\n            if level_sum > best_sum:\n                best_sum = level_sum\n                best_level = i + 1\n        return best_level`,
      cpp: '',
      java: '',
    },
  }),

  // 11. Linked List - Sorted Two-List Merge
  'linked_list': (revisionId: string) => ({
    id: `practice-${revisionId}`,
    revisionId,
    title: 'Merge Two Sorted Node Sequences',
    statement:
      'Given two sorted integer sequences list1 and list2 representing linked lists, merge them into a single sorted sequence using the two-pointer merge step.',
    difficulty: 'Easy',
    topic: 'Linked List',
    subtopic: 'Two-Pointer Merge',
    pattern: 'Sorted Merge',
    inputFormat: 'list1 = [1, 2, 4], list2 = [1, 3, 4]',
    outputFormat: '[1, 1, 2, 3, 4, 4]',
    constraints: ['0 <= list1.length, list2.length <= 50', '-100 <= val <= 100', 'Both lists are sorted ascending.'],
    examples: [
      { input: 'list1 = [1, 2, 4], list2 = [1, 3, 4]', output: '[1, 1, 2, 3, 4, 4]', explanation: 'Merged in sorted order.' },
      { input: 'list1 = [], list2 = [0]', output: '[0]', explanation: 'First list is empty.' },
    ],
    expectedTimeComplexity: 'O(n)',
    expectedSpaceComplexity: 'O(n)',
    starterCode: {
      python: `class Solution:\n    def mergeTwoLists(self, list1: list[int], list2: list[int]) -> list[int]:\n        # Write your code here\n        return []`,
      cpp: `#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<int> mergeTwoLists(vector<int>& list1, vector<int>& list2) {\n        // Write your code here\n        return {};\n    }\n};`,
      java: `class Solution {\n    public int[] mergeTwoLists(int[] list1, int[] list2) {\n        // Write your code here\n        return new int[]{};\n    }\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests: [
      { input: 'list1 = [1, 2, 4], list2 = [1, 3, 4]', expectedOutput: '[1, 1, 2, 3, 4, 4]' },
      { input: 'list1 = [], list2 = [0]', expectedOutput: '[0]' },
    ],
    hiddenTests: [
      { input: 'list1 = [], list2 = []', expectedOutput: '[]' },
      { input: 'list1 = [5, 10], list2 = [1, 2, 12]', expectedOutput: '[1, 2, 5, 10, 12]' },
      { input: 'list1 = [-3, 0, 2], list2 = [-2, 1, 3]', expectedOutput: '[-3, -2, 0, 1, 2, 3]' },
    ],
    referenceSolutions: {
      python: `class Solution:\n    def mergeTwoLists(self, list1: list[int], list2: list[int]) -> list[int]:\n        res = []\n        i = 0\n        j = 0\n        while i < len(list1) and j < len(list2):\n            if list1[i] <= list2[j]:\n                res.append(list1[i])\n                i += 1\n            else:\n                res.append(list2[j])\n                j += 1\n        while i < len(list1):\n            res.append(list1[i])\n            i += 1\n        while j < len(list2):\n            res.append(list2[j])\n            j += 1\n        return res`,
      cpp: '',
      java: '',
    },
  }),
};

/**
 * Identify best matching template based on problem metadata
 */
export function matchTemplateKey(
  name: string = '',
  topic: string = '',
  pattern: string = '',
  subtopic: string = ''
): string {
  const text = `${name} ${topic} ${subtopic} ${pattern}`.toLowerCase();

  if (
    text.includes('backtrack') ||
    text.includes('permut') ||
    text.includes('subset') ||
    text.includes('combin') ||
    text.includes('n-queen') ||
    text.includes('queen')
  ) {
    return 'backtracking';
  }
  if (
    /\btree\b|\btrees\b|\bbst\b|\binorder\b|\bpreorder\b|\bpostorder\b|\blevel order\b/.test(text)
  ) {
    return 'trees';
  }
  if (text.includes('linked list') || text.includes('linked-list') || text.includes('merge two sorted lists')) {
    return 'linked_list';
  }
  if (text.includes('parenthes') || text.includes('bracket') || text.includes('stack')) {
    return 'valid_parentheses';
  }
  if (
    text.includes('window') ||
    text.includes('substring') ||
    text.includes('two pointer') ||
    text.includes('water') ||
    text.includes('string') ||
    text.includes('palindrome') ||
    text.includes('anagram') ||
    text.includes('zigzag')
  ) {
    return 'sliding_window';
  }
  if (text.includes('binary search') || text.includes('rotated') || text.includes('search insert') || text.includes('bisect')) {
    return 'binary_search';
  }
  if (text.includes('course') || text.includes('graph') || text.includes('island') || text.includes('topological') || text.includes('bfs') || text.includes('dfs')) {
    return 'graphs';
  }
  if (text.includes('interval') || text.includes('overlap') || text.includes('meeting') || text.includes('greedy')) {
    return 'intervals';
  }
  if (text.includes('bit') || text.includes('xor') || text.includes('single number') || text.includes('hamming')) {
    return 'bit_manipulation';
  }
  if (text.includes('dp') || text.includes('climb') || text.includes('coin') || text.includes('robber') || text.includes('dynamic') || text.includes('subsequence')) {
    return 'dynamic_programming';
  }
  // Default to Arrays & Hashing (Two Sum / Target Pair)
  return 'two_sum';
}

export interface ProblemGeneratorMeta {
  name?: string;
  topic?: string;
  subtopic?: string;
  pattern?: string;
  difficulty?: string;
  url?: string | null;
}

export function generateTemplatePracticeProblem(
  revisionId: string,
  problemMeta?: ProblemGeneratorMeta
): PracticeProblemWithJudge {
  const name = problemMeta?.name || 'Two Sum';
  const topic = problemMeta?.topic || 'Arrays';
  const subtopic = problemMeta?.subtopic || '';
  const pattern = problemMeta?.pattern || 'Complement Lookup';

  const key = matchTemplateKey(name, topic, pattern, subtopic);
  const templateFn = DSA_TEMPLATES[key] || DSA_TEMPLATES['two_sum'];
  const generated = templateFn(revisionId);

  return {
    ...generated,
    basedOnProblem: problemMeta?.name || generated.title,
    checkerType: generated.checkerType ?? 'trimmed',
  };
}

function inferComplexity(key: string): { time: string; space: string } {
  switch (key) {
    case 'backtracking':
      return { time: 'O(n!)', space: 'O(n)' };
    case 'binary_search':
      return { time: 'O(log n)', space: 'O(1)' };
    case 'intervals':
      return { time: 'O(n log n)', space: 'O(n)' };
    case 'graphs':
      return { time: 'O(V + E)', space: 'O(V + E)' };
    case 'bit_manipulation':
      return { time: 'O(n)', space: 'O(1)' };
    default:
      return { time: 'O(n)', space: 'O(n)' };
  }
}

export function detailToPracticeProblem(
  revisionId: string,
  detail: NonNullable<ReturnType<typeof findLeetCodeDetail>>,
  problemMeta?: ProblemGeneratorMeta
): PracticeProblemWithJudge {
  const fallback = generateTemplatePracticeProblem(revisionId, problemMeta);
  const key = matchTemplateKey(
    detail.t,
    detail.tp[0] || problemMeta?.topic || '',
    problemMeta?.pattern || '',
    detail.tp[1] || problemMeta?.subtopic || ''
  );
  const complexity = inferComplexity(key);

  const visibleTests =
    detail.vt.length > 0
      ? detail.vt
      : detail.ex.length > 0
        ? detail.ex.map(x => ({ input: x.input, expectedOutput: x.output }))
        : fallback.visibleTests;

  const hiddenTests =
    detail.ht.length > 0
      ? detail.ht
      : visibleTests.length > 0
        ? visibleTests
        : fallback.hiddenTests;

  return {
    id: `practice-${revisionId}`,
    revisionId,
    title: detail.t,
    statement: detail.st,
    difficulty: detail.d,
    topic: detail.tp[0] || problemMeta?.topic || 'Algorithms',
    subtopic: detail.tp[1] || problemMeta?.subtopic || null,
    pattern: problemMeta?.pattern && problemMeta.pattern !== 'Standard Pattern'
      ? problemMeta.pattern
      : detail.tp[1] || detail.tp[0] || 'Core Pattern',
    basedOnProblem: problemMeta?.name || detail.t,
    inputFormat: visibleTests[0]?.input ?? null,
    outputFormat: visibleTests[0]?.expectedOutput ?? null,
    constraints: detail.c,
    examples: detail.ex,
    expectedTimeComplexity: complexity.time,
    expectedSpaceComplexity: complexity.space,
    starterCode: {
      python: detail.sc,
      cpp: `// Write your C++ solution for ${detail.t}\nclass Solution {\npublic:\n    // See Python starter signature\n};`,
      java: `// Write your Java solution for ${detail.t}\nclass Solution {\n    // See Python starter signature\n}`,
    },
    allowedLanguages: ['python', 'cpp', 'java'],
    visibleTests,
    hiddenTests,
    checkerType: isOrderInsensitiveProblem(`${detail.t} ${detail.st}`) ? 'unordered' : 'trimmed',
    referenceSolutions: {
      python: detail.sol,
      cpp: '',
      java: '',
    },
  };
}

/**
 * Picks a similar, unsolved problem from the database in the same topic for revision practice;
 * falls back to the exact problem or a DSA pattern template if no similar problem is available.
 */
export function generateSimilarTopicPracticeProblem(
  revisionId: string,
  problemMeta?: ProblemGeneratorMeta,
  options?: {
    excludeNames?: string[];
    excludeUrls?: string[];
    revisionNumber?: number;
  }
): PracticeProblemWithJudge {
  const similar = findSimilarUnsolvedLeetCodeDetail({
    topic: problemMeta?.topic,
    subtopic: problemMeta?.subtopic,
    difficulty: problemMeta?.difficulty,
    excludeNames: [
      ...(options?.excludeNames ?? []),
      ...(problemMeta?.name ? [problemMeta.name] : []),
    ],
    excludeUrls: [
      ...(options?.excludeUrls ?? []),
      ...(problemMeta?.url ? [problemMeta.url] : []),
    ],
    seed: Math.max(0, (options?.revisionNumber ?? 1) - 1),
  });

  if (similar && similar.st) {
    return detailToPracticeProblem(revisionId, similar, problemMeta);
  }

  return generateDynamicPracticeProblem(revisionId, problemMeta);
}

/**
 * Generate an exact problem (from preprocessed HF LeetCode dataset) or rich fallback template
 */
export function generateDynamicPracticeProblem(
  revisionId: string,
  problemMeta?: ProblemGeneratorMeta
): PracticeProblemWithJudge {
  const fallback = generateTemplatePracticeProblem(revisionId, problemMeta);
  const detail = findLeetCodeDetail({
    url: problemMeta?.url,
    name: problemMeta?.name,
  });

  if (!detail || !detail.st) {
    return fallback;
  }

  return detailToPracticeProblem(revisionId, detail, problemMeta);
}

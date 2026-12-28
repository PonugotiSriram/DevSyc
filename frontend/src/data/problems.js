export const PROBLEMS = [
  {
    id: 1,
    title: "Two Sum",
    difficulty: "Easy",
    topic: "Hashing",
    description:
      "Given an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`. You may assume that each input would have exactly one solution, and you may not use the same element twice.",
    examples: [
      {
        input: "nums = [2, 7, 11, 15], target = 9",
        output: "[0, 1]",
        explanation: "Because nums[0] + nums[1] == 9, we return [0, 1].",
      },
      {
        input: "nums = [3, 2, 4], target = 6",
        output: "[1, 2]",
        explanation: "nums[1] + nums[2] == 2 + 4 == 6.",
      },
    ],
    constraints: [
      "2 <= nums.length <= 10^4",
      "-10^9 <= nums[i] <= 10^9",
      "-10^9 <= target <= 10^9",
      "Only one valid answer exists.",
    ],
  },
  {
    id: 2,
    title: "Reverse a Linked List",
    difficulty: "Easy",
    topic: "Linked List",
    description:
      "Given the `head` of a singly linked list, reverse the list, and return the reversed list.",
    examples: [
      {
        input: "head = [1, 2, 3, 4, 5]",
        output: "[5, 4, 3, 2, 1]",
        explanation: "The list is reversed node by node.",
      },
      {
        input: "head = [1, 2]",
        output: "[2, 1]",
        explanation: "The two nodes swap positions after reversing pointers.",
      },
    ],
    constraints: [
      "The number of nodes in the list is in the range [0, 5000].",
      "-5000 <= Node.val <= 5000",
    ],
  },
  {
    id: 3,
    title: "Valid Parentheses",
    difficulty: "Easy",
    topic: "Stack",
    description:
      "Given a string `s` containing just the characters '(', ')', '{', '}', '[' and ']', determine if the input string is valid. An input string is valid if open brackets are closed by the same type of brackets in the correct order.",
    examples: [
      {
        input: "s = '()[]{}'",
        output: "true",
        explanation: "All brackets are matched and closed properly.",
      },
      {
        input: "s = '(]'",
        output: "false",
        explanation: "Opening '(' cannot be closed by ']'.",
      },
    ],
    constraints: [
      "1 <= s.length <= 10^4",
      "s consists of parentheses only '()[]{}'.",
    ],
  },
  {
    id: 4,
    title: "Best Time to Buy and Sell Stock",
    difficulty: "Easy",
    topic: "Arrays",
    description:
      "You are given an array `prices` where `prices[i]` is the price of a given stock on the `i`-th day. Maximize your profit by choosing a single day to buy one stock and a different future day to sell it. Return the maximum profit, or `0` if no profit is possible.",
    examples: [
      {
        input: "prices = [7, 1, 5, 3, 6, 4]",
        output: "5",
        explanation: "Buy on day 2 (price = 1) and sell on day 5 (price = 6), profit = 5.",
      },
      {
        input: "prices = [7, 6, 4, 3, 1]",
        output: "0",
        explanation: "No transactions yield a positive profit.",
      },
    ],
    constraints: [
      "1 <= prices.length <= 10^5",
      "0 <= prices[i] <= 10^4",
    ],
  },
  {
    id: 5,
    title: "Maximum Subarray",
    difficulty: "Medium",
    topic: "Arrays",
    description:
      "Given an integer array `nums`, find the contiguous subarray with the largest sum, and return its sum.",
    examples: [
      {
        input: "nums = [-2, 1, -3, 4, -1, 2, 1, -5, 4]",
        output: "6",
        explanation: "The subarray [4, -1, 2, 1] has the largest sum 6.",
      },
      {
        input: "nums = [5, 4, -1, 7, 8]",
        output: "23",
        explanation: "The entire array [5, 4, -1, 7, 8] gives the maximum sum 23.",
      },
    ],
    constraints: [
      "1 <= nums.length <= 10^5",
      "-10^4 <= nums[i] <= 10^4",
    ],
  },
  {
    id: 6,
    title: "Product of Array Except Self",
    difficulty: "Medium",
    topic: "Arrays",
    description:
      "Given an integer array `nums`, return an array `answer` such that `answer[i]` is equal to the product of all the elements of `nums` except `nums[i]`. Solve it in O(n) time without using the division operation.",
    examples: [
      {
        input: "nums = [1, 2, 3, 4]",
        output: "[24, 12, 8, 6]",
        explanation: "Each position multiplies all other elements together.",
      },
      {
        input: "nums = [-1, 1, 0, -3, 3]",
        output: "[0, 0, 9, 0, 0]",
        explanation: "Only index 2 excludes the zero, giving (-1)*1*(-3)*3 = 9.",
      },
    ],
    constraints: [
      "2 <= nums.length <= 10^5",
      "-30 <= nums[i] <= 30",
      "The product of any prefix or suffix fits in a 32-bit integer.",
    ],
  },
  {
    id: 7,
    title: "Valid Anagram",
    difficulty: "Easy",
    topic: "Strings",
    description:
      "Given two strings `s` and `t`, return `true` if `t` is an anagram of `s`, and `false` otherwise.",
    examples: [
      {
        input: "s = 'anagram', t = 'nagaram'",
        output: "true",
        explanation: "Both strings contain the exact same characters with identical frequencies.",
      },
      {
        input: "s = 'rat', t = 'car'",
        output: "false",
        explanation: "'t' does not contain 'c' and 's' does not contain 'c'.",
      },
    ],
    constraints: [
      "1 <= s.length, t.length <= 5 * 10^4",
      "s and t consist of lowercase English letters.",
    ],
  },
  {
    id: 8,
    title: "Longest Palindromic Substring",
    difficulty: "Medium",
    topic: "Strings",
    description:
      "Given a string `s`, return the longest palindromic substring in `s`.",
    examples: [
      {
        input: "s = 'babad'",
        output: "'bab'",
        explanation: "'aba' is also a valid longest palindromic substring.",
      },
      {
        input: "s = 'cbbd'",
        output: "'bb'",
        explanation: "'bb' is the longest substring that reads the same forward and backward.",
      },
    ],
    constraints: [
      "1 <= s.length <= 1000",
      "s consists only of digits and English letters.",
    ],
  },
  {
    id: 9,
    title: "Group Anagrams",
    difficulty: "Medium",
    topic: "Hashing",
    description:
      "Given an array of strings `strs`, group the anagrams together. You can return the answer in any order.",
    examples: [
      {
        input: "strs = ['eat', 'tea', 'tan', 'ate', 'nat', 'bat']",
        output: "[['bat'], ['nat', 'tan'], ['ate', 'eat', 'tea']]",
        explanation: "Strings sharing the same character counts are placed in the same group.",
      },
      {
        input: "strs = ['']",
        output: "[['']]",
        explanation: "A single empty string forms a group of size one.",
      },
    ],
    constraints: [
      "1 <= strs.length <= 10^4",
      "0 <= strs[i].length <= 100",
      "strs[i] consists of lowercase English letters.",
    ],
  },
  {
    id: 10,
    title: "Valid Palindrome",
    difficulty: "Easy",
    topic: "Two Pointers",
    description:
      "A phrase is a palindrome if, after converting all uppercase letters into lowercase letters and removing all non-alphanumeric characters, it reads the same forward and backward. Given a string `s`, return `true` if it is a palindrome.",
    examples: [
      {
        input: "s = 'A man, a plan, a canal: Panama'",
        output: "true",
        explanation: "'amanaplanacanalpanama' is a palindrome.",
      },
      {
        input: "s = 'race a car'",
        output: "false",
        explanation: "'raceacar' is not a palindrome.",
      },
    ],
    constraints: [
      "1 <= s.length <= 2 * 10^5",
      "s consists only of printable ASCII characters.",
    ],
  },
  {
    id: 11,
    title: "Container With Most Water",
    difficulty: "Medium",
    topic: "Two Pointers",
    description:
      "You are given an integer array `height` of length `n`. There are `n` vertical lines drawn where the `i`-th line has height `height[i]`. Find two lines that together with the x-axis form a container that holds the most water.",
    examples: [
      {
        input: "height = [1, 8, 6, 2, 5, 4, 8, 3, 7]",
        output: "49",
        explanation: "Lines at indices 1 and 8 have height min(8, 7) = 7 and width 7, area = 49.",
      },
      {
        input: "height = [1, 1]",
        output: "1",
        explanation: "Width is 1 and height is 1, so area = 1.",
      },
    ],
    constraints: [
      "n == height.length",
      "2 <= n <= 10^5",
      "0 <= height[i] <= 10^4",
    ],
  },
  {
    id: 12,
    title: "3Sum",
    difficulty: "Medium",
    topic: "Two Pointers",
    description:
      "Given an integer array `nums`, return all unique triplets `[nums[i], nums[j], nums[k]]` such that `i != j`, `i != k`, `j != k`, and `nums[i] + nums[j] + nums[k] == 0`. The solution set must not contain duplicate triplets.",
    examples: [
      {
        input: "nums = [-1, 0, 1, 2, -1, -4]",
        output: "[[-1, -1, 2], [-1, 0, 1]]",
        explanation: "The two distinct triplets summing to 0 are [-1, -1, 2] and [-1, 0, 1].",
      },
      {
        input: "nums = [0, 1, 1]",
        output: "[]",
        explanation: "No three elements sum to 0.",
      },
    ],
    constraints: [
      "3 <= nums.length <= 3000",
      "-10^5 <= nums[i] <= 10^5",
    ],
  },
  {
    id: 13,
    title: "Longest Substring Without Repeating Characters",
    difficulty: "Medium",
    topic: "Sliding Window",
    description:
      "Given a string `s`, find the length of the longest substring without duplicate characters.",
    examples: [
      {
        input: "s = 'abcabcbb'",
        output: "3",
        explanation: "The answer is 'abc', with length 3.",
      },
      {
        input: "s = 'pwwkew'",
        output: "3",
        explanation: "The answer is 'wke', with length 3 (must be a contiguous substring).",
      },
    ],
    constraints: [
      "0 <= s.length <= 5 * 10^4",
      "s consists of English letters, digits, symbols, and spaces.",
    ],
  },
  {
    id: 14,
    title: "Minimum Window Substring",
    difficulty: "Hard",
    topic: "Sliding Window",
    description:
      "Given two strings `s` and `t`, return the minimum window substring of `s` such that every character in `t` (including duplicates) is included in the window. If no such substring exists, return an empty string `\"\"`.",
    examples: [
      {
        input: "s = 'ADOBECODEBANC', t = 'ABC'",
        output: "'BANC'",
        explanation: "'BANC' is the shortest substring containing 'A', 'B', and 'C'.",
      },
      {
        input: "s = 'a', t = 'aa'",
        output: "''",
        explanation: "Both 'a' characters from t must be present, which is impossible.",
      },
    ],
    constraints: [
      "1 <= s.length, t.length <= 10^5",
      "s and t consist of uppercase and lowercase English letters.",
    ],
  },
  {
    id: 15,
    title: "Min Stack",
    difficulty: "Medium",
    topic: "Stack",
    description:
      "Design a stack that supports `push`, `pop`, `top`, and retrieving the minimum element (`getMin`) all in constant O(1) time complexity.",
    examples: [
      {
        input: "push(-2), push(0), push(-3), getMin(), pop(), top(), getMin()",
        output: "-3, 0, -2",
        explanation: "After popping -3, the top is 0 and the minimum returns to -2.",
      },
      {
        input: "push(5), push(2), push(2), pop(), getMin()",
        output: "2",
        explanation: "One copy of 2 remains on the stack, so the minimum is still 2.",
      },
    ],
    constraints: [
      "-2^31 <= val <= 2^31 - 1",
      "pop, top, and getMin are always called on non-empty stacks.",
      "At most 3 * 10^4 calls will be made to stack operations.",
    ],
  },
  {
    id: 16,
    title: "Merge Two Sorted Lists",
    difficulty: "Easy",
    topic: "Linked List",
    description:
      "You are given the heads of two sorted linked lists `list1` and `list2`. Merge the two lists into one sorted list by splicing together the nodes and return the head of the merged list.",
    examples: [
      {
        input: "list1 = [1, 2, 4], list2 = [1, 3, 4]",
        output: "[1, 1, 2, 3, 4, 4]",
        explanation: "Nodes from both lists are interleaved in non-decreasing order.",
      },
      {
        input: "list1 = [], list2 = [0]",
        output: "[0]",
        explanation: "When one list is empty, return the other list.",
      },
    ],
    constraints: [
      "The number of nodes in both lists is in the range [0, 50].",
      "-100 <= Node.val <= 100",
      "Both list1 and list2 are sorted in non-decreasing order.",
    ],
  },
  {
    id: 17,
    title: "Binary Search",
    difficulty: "Easy",
    topic: "Binary Search",
    description:
      "Given an array of integers `nums` sorted in ascending order and an integer `target`, write a function to search `target` in `nums`. If `target` exists, return its index; otherwise return `-1`. Your algorithm must run in O(log n) time.",
    examples: [
      {
        input: "nums = [-1, 0, 3, 5, 9, 12], target = 9",
        output: "4",
        explanation: "9 exists in nums and its index is 4.",
      },
      {
        input: "nums = [-1, 0, 3, 5, 9, 12], target = 2",
        output: "-1",
        explanation: "2 does not exist in nums, so return -1.",
      },
    ],
    constraints: [
      "1 <= nums.length <= 10^4",
      "-10^4 < nums[i], target < 10^4",
      "All integers in nums are unique and sorted in ascending order.",
    ],
  },
  {
    id: 18,
    title: "Search in Rotated Sorted Array",
    difficulty: "Medium",
    topic: "Binary Search",
    description:
      "Given a sorted array of distinct integers `nums` that has been rotated at an unknown pivot index, and an integer `target`, return the index of `target` if it is in `nums`, or `-1` otherwise. Achieve O(log n) runtime complexity.",
    examples: [
      {
        input: "nums = [4, 5, 6, 7, 0, 1, 2], target = 0",
        output: "4",
        explanation: "The value 0 is located at index 4.",
      },
      {
        input: "nums = [4, 5, 6, 7, 0, 1, 2], target = 3",
        output: "-1",
        explanation: "3 is not present in the array.",
      },
    ],
    constraints: [
      "1 <= nums.length <= 5000",
      "-10^4 <= nums[i], target <= 10^4",
      "All values of nums are unique.",
    ],
  },
  {
    id: 19,
    title: "Invert Binary Tree",
    difficulty: "Easy",
    topic: "Trees",
    description:
      "Given the `root` of a binary tree, invert the tree (swap the left and right subtrees of every node), and return its root.",
    examples: [
      {
        input: "root = [4, 2, 7, 1, 3, 6, 9]",
        output: "[4, 7, 2, 9, 6, 3, 1]",
        explanation: "Every node's left and right children are swapped recursively.",
      },
      {
        input: "root = [2, 1, 3]",
        output: "[2, 3, 1]",
        explanation: "Children 1 and 3 are swapped under root 2.",
      },
    ],
    constraints: [
      "The number of nodes in the tree is in the range [0, 100].",
      "-100 <= Node.val <= 100",
    ],
  },
  {
    id: 20,
    title: "Validate Binary Search Tree",
    difficulty: "Medium",
    topic: "Trees",
    description:
      "Given the `root` of a binary tree, determine if it is a valid binary search tree (BST). Every node's left subtree must contain only strictly smaller keys, and its right subtree only strictly greater keys.",
    examples: [
      {
        input: "root = [2, 1, 3]",
        output: "true",
        explanation: "1 < 2 < 3 satisfies BST ordering.",
      },
      {
        input: "root = [5, 1, 4, null, null, 3, 6]",
        output: "false",
        explanation: "The root's right child is 4, which is less than 5.",
      },
    ],
    constraints: [
      "The number of nodes in the tree is in the range [1, 10^4].",
      "-2^31 <= Node.val <= 2^31 - 1",
    ],
  },
  {
    id: 21,
    title: "Number of Islands",
    difficulty: "Medium",
    topic: "Graphs",
    description:
      "Given an `m x n` 2D grid map of `'1'`s (land) and `'0'`s (water), return the number of islands. An island is surrounded by water and formed by connecting adjacent lands horizontally or vertically.",
    examples: [
      {
        input: "grid = [['1','1','1','1','0'],['1','1','0','1','0'],['1','1','0','0','0'],['0','0','0','0','0']]",
        output: "1",
        explanation: "All land cells are connected orthogonally into a single island.",
      },
      {
        input: "grid = [['1','1','0','0','0'],['1','1','0','0','0'],['0','0','1','0','0'],['0','0','0','1','1']]",
        output: "3",
        explanation: "There are three separate connected components of land.",
      },
    ],
    constraints: [
      "m == grid.length, n == grid[i].length",
      "1 <= m, n <= 300",
      "grid[i][j] is '0' or '1'.",
    ],
  },
  {
    id: 22,
    title: "Course Schedule",
    difficulty: "Medium",
    topic: "Graphs",
    description:
      "There are `numCourses` courses labeled `0` to `numCourses - 1`. Given an array `prerequisites` where `[a, b]` means you must take course `b` before course `a`, return `true` if you can finish all courses (i.e., the graph has no cycle).",
    examples: [
      {
        input: "numCourses = 2, prerequisites = [[1, 0]]",
        output: "true",
        explanation: "Take course 0 first, then course 1.",
      },
      {
        input: "numCourses = 2, prerequisites = [[1, 0], [0, 1]]",
        output: "false",
        explanation: "Course 0 and course 1 depend on each other, forming a cycle.",
      },
    ],
    constraints: [
      "1 <= numCourses <= 2000",
      "0 <= prerequisites.length <= 5000",
      "All prerequisite pairs are unique.",
    ],
  },
  {
    id: 23,
    title: "Climbing Stairs",
    difficulty: "Easy",
    topic: "Dynamic Programming",
    description:
      "You are climbing a staircase that takes `n` steps to reach the top. Each time you can either climb 1 or 2 steps. Return the number of distinct ways you can climb to the top.",
    examples: [
      {
        input: "n = 2",
        output: "2",
        explanation: "Two ways: (1 + 1) or (2).",
      },
      {
        input: "n = 3",
        output: "3",
        explanation: "Three ways: (1 + 1 + 1), (1 + 2), or (2 + 1).",
      },
    ],
    constraints: [
      "1 <= n <= 45",
    ],
  },
  {
    id: 24,
    title: "Coin Change",
    difficulty: "Medium",
    topic: "Dynamic Programming",
    description:
      "You are given an integer array `coins` representing coins of different denominations and an integer `amount` representing a total amount of money. Return the fewest number of coins needed to make up that amount, or `-1` if it cannot be formed.",
    examples: [
      {
        input: "coins = [1, 2, 5], amount = 11",
        output: "3",
        explanation: "11 = 5 + 5 + 1 uses 3 coins.",
      },
      {
        input: "coins = [2], amount = 3",
        output: "-1",
        explanation: "3 cannot be formed using only coins of value 2.",
      },
    ],
    constraints: [
      "1 <= coins.length <= 12",
      "1 <= coins[i] <= 2^31 - 1",
      "0 <= amount <= 10^4",
    ],
  },
  {
    id: 25,
    title: "Edit Distance",
    difficulty: "Hard",
    topic: "Dynamic Programming",
    description:
      "Given two strings `word1` and `word2`, return the minimum number of operations required to convert `word1` to `word2`. Allowed operations are inserting a character, deleting a character, or replacing a character.",
    examples: [
      {
        input: "word1 = 'horse', word2 = 'ros'",
        output: "3",
        explanation: "horse -> rorse (replace h with r) -> rose (remove r) -> ros (remove e).",
      },
      {
        input: "word1 = 'intention', word2 = 'execution'",
        output: "5",
        explanation: "Five edit operations transform 'intention' into 'execution'.",
      },
    ],
    constraints: [
      "0 <= word1.length, word2.length <= 500",
      "word1 and word2 consist of lowercase English letters.",
    ],
  },
];

export default PROBLEMS;

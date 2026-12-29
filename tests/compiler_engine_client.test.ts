import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPILER_LANGUAGE_OPTIONS,
  getCompilerStarterCode,
  inferFunctionMetaFromStarter,
  mapEngineRunTestsResponse,
  mapEngineStatus,
  toCompilerEngineLanguage,
} from '../lib/compilerEngineClient.ts';

test('compiler engine client exposes all 8 required languages', () => {
  const keys = COMPILER_LANGUAGE_OPTIONS.map(item => item.apiKey);
  assert.deepEqual(keys, [
    'python3',
    'cpp',
    'java',
    'javascript',
    'c',
    'go',
    'php',
    'ruby',
  ]);
  assert.equal(toCompilerEngineLanguage('python'), 'python3');
  assert.equal(toCompilerEngineLanguage('javascript'), 'javascript');
  assert.equal(toCompilerEngineLanguage('go'), 'go');
});

test('inferFunctionMetaFromStarter derives typed function signature cleanly', () => {
  const starter = `class Solution:\n    def twoSum(self, nums: list[int], target: int) -> list[int]:\n        # Write your code here\n        pass\n`;
  const meta = inferFunctionMetaFromStarter(starter);
  assert.ok(meta);
  assert.equal(meta.functionName, 'twoSum');
  assert.equal(meta.className, 'Solution');
  assert.deepEqual(meta.parameters, [
    { name: 'nums', type: 'list[int]' },
    { name: 'target', type: 'int' },
  ]);
  assert.equal(meta.returnType, 'list[int]');
});

test('getCompilerStarterCode generates matching stubs for extra languages without altering core 3', () => {
  const core = {
    python: 'class Solution:\n    def addNumbers(self, a: int, b: int) -> int:\n        pass',
    cpp: 'int addNumbers(int a, int b) {}',
    java: 'class Solution { public int addNumbers(int a, int b) { return 0; } }',
  };
  assert.equal(getCompilerStarterCode('python', core), core.python);
  assert.match(getCompilerStarterCode('javascript', core), /function addNumbers\(a, b\)/);
  assert.match(getCompilerStarterCode('php', core), /function addNumbers\(\$a, \$b\)/);
  assert.match(getCompilerStarterCode('ruby', core), /def addNumbers\(a, b\)/);
  assert.match(getCompilerStarterCode('go', core), /func addNumbers\(a int, b int\) int/);
  assert.match(getCompilerStarterCode('c', core), /int addNumbers\(int a, int b\)/);
});

test('mapEngineStatus and mapEngineRunTestsResponse map diagnostics accurately', () => {
  assert.equal(mapEngineStatus('compilation_error'), 'compile_error');
  assert.equal(mapEngineStatus('syntax_error'), 'compile_error');
  assert.equal(mapEngineStatus('segmentation_fault'), 'runtime_error');
  assert.equal(mapEngineStatus('time_limit_exceeded'), 'time_limit');
  assert.equal(mapEngineStatus('memory_limit_exceeded'), 'memory_limit');

  const mapped = mapEngineRunTestsResponse(
    {
      language: 'cpp',
      language_id: 105,
      language_name: 'C++ (GCC 14.1.0)',
      execution_mode: 'function',
      status: 'compilation_error',
      all_passed: false,
      total_tests: 2,
      passed_count: 0,
      failed_count: 2,
      compile_output: "main.cpp:4:5: error: expected ';'",
      diagnostics: [{ file: 'main.cpp', line: 4, column: 5, message: "expected ';'" }],
      total_time_seconds: 0.015,
      max_memory_kb: 4096,
      results: [
        {
          index: 1,
          passed: false,
          status: 'compilation_error',
          is_hidden: false,
          input: [2, 3],
          expected_output: 5,
          error_message: "expected ';'",
        },
        {
          index: 2,
          passed: false,
          status: 'compilation_error',
          is_hidden: true,
        },
      ],
      submission_tokens: ['tok-12345678'],
    },
    'run'
  );
  assert.equal(mapped.status, 'compile_error');
  assert.equal(mapped.runtimeMs, 15);
  assert.match(mapped.compilerOutput || '', /main\.cpp:4:5/);
  assert.equal(mapped.visibleResults?.[0].input, '[2,3]');
  assert.equal(mapped.visibleResults?.[1].input, undefined);
});

// Read the output of aapt2 dump permissions.
export function findUnexpectedPermissions(dump: string): string[] {
  const [header, ...lines] = dump.trim().split(/\r?\n/);
  const packageName = header?.match(/^package: (\S+)$/)?.[1];
  if (!packageName) {
    throw new Error("aapt2 did not give the package name.");
  }

  const receiver = `${packageName}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`;
  const findings: string[] = [];
  for (const line of lines) {
    const name =
      line.match(/^permission: (\S+)$/)?.[1] ??
      line.match(/^uses-permission(?:-sdk-\d+)?: name='([^']+)'(?: .*)?$/)?.[1];
    if (!name) {
      throw new Error("Cannot read this line from aapt2: " + line);
    }
    if (name !== "android.permission.CAMERA" && name !== receiver) {
      findings.push(name);
    }
  }
  return findings;
}

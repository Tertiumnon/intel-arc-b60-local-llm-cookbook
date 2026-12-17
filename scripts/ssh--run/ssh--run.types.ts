export interface RemoteCommand {
  host: string;
  /** The words the remote shell runs; ssh joins them into one command line. */
  args: string[];
  /** Text piped to the remote command's stdin; leave out for a command that reads none. */
  script?: string;
  /** Echo the remote output as it arrives, for a command that runs for minutes. */
  live?: boolean;
}

export interface RemoteResult {
  code: number;
  /** stdout and stderr together, for a log line or an error message. */
  output: string;
  /** stdout alone, for output that has to parse. */
  stdout: string;
}
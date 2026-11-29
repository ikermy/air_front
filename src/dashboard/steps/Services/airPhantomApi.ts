import { authFetch } from "../../../utils/easyUtils";

export type AirDevice = {
    id: string;
    name: string;
    os: string;
    arch: string;
    os_version: string;
    status: string;
    output_mode: string;
    agent_version: string;
    protocol_version: number;
    config_version: number;
    blocked_by: string;
    last_seen: string | null;
    last_error: string;
    created_at: string;
    revoked_at: string | null;
};

export type AirRemoteConfig = {
    output_mode?: string;
    language?: string;
    hotkeys?: Record<string, string>;
    debug?: boolean;
};

export type AirState = {
    service: string;
    device: {
        id: string;
        name: string;
        status: string;
        online: boolean;
        output_mode: string;
        desired_output_mode?: string;
        config?: AirRemoteConfig;
        config_version?: number;
        last_seen: string | null;
    } | null;
    devices: AirDevice[];
    readiness: Record<string, boolean>;
    next_step: string;
    hints: string[];
};

export type AirEnrollment = {
    code: string;
    expires_at: string;
    ttl_sec: number;
};

export type AirViewerSession = {
    session_id: string;
    pairing_code: string;
    expires_at: string;
    qr_url: string;
};

export type AirViewerStatus = {
    session_id: string;
    device_id: string;
    status: string;
    expires_at: string;
    created_at: string;
};

export type AirDownload = {
    platform: string;
    arch: string;
    version: string;
    url: string;
    sha256: string;
    signature: string;
};

async function readJSON<T>(response: Response): Promise<T> {
    if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
            const data = await response.json();
            if (data?.error) message = data.error;
        } catch {
            // ignore non-JSON error body
        }
        throw new Error(message);
    }
    return response.json();
}

export async function fetchAirState(): Promise<AirState> {
    const response = await authFetch("/v1/air/state", { method: "GET" });
    return readJSON<AirState>(response);
}

export async function createEnrollmentCode(): Promise<AirEnrollment> {
    const response = await authFetch("/v1/air/enrollment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
    });
    return readJSON<AirEnrollment>(response);
}

export async function fetchDownloadInfo(): Promise<AirDownload> {
    const response = await authFetch("/v1/air/download", { method: "GET" });
    return readJSON<AirDownload>(response);
}

export async function createViewerSession(deviceId: string): Promise<AirViewerSession> {
    const response = await authFetch("/v1/air/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: deviceId }),
    });
    return readJSON<AirViewerSession>(response);
}

export async function fetchViewerSession(sessionId: string): Promise<AirViewerStatus> {
    const response = await authFetch(`/v1/air/session/${encodeURIComponent(sessionId)}`, { method: "GET" });
    return readJSON<AirViewerStatus>(response);
}

export async function closeViewerSession(sessionId: string): Promise<void> {
    const response = await authFetch("/v1/air/session/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId }),
    });
    if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
            const data = await response.json();
            if (data?.error) message = data.error;
        } catch {
            // ignore non-JSON error body
        }
        throw new Error(message);
    }
}

export type AirDeviceCommand = "stop" | "restart";

export async function sendAirDeviceCommand(deviceId: string, command: AirDeviceCommand): Promise<void> {
    const response = await authFetch("/v1/air/device/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: deviceId, command }),
    });
    await readJSON<{ ok: boolean }>(response);
}

export async function revokeAirDevice(deviceId: string): Promise<void> {
    const response = await authFetch("/v1/air/device/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: deviceId }),
    });
    if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
            const data = await response.json();
            if (data?.error) message = data.error;
        } catch {
            // ignore non-JSON error body
        }
        throw new Error(message);
    }
}

export async function saveAirDeviceConfig(
    deviceId: string,
    outputMode: string,
    hotkeys: Record<string, string>,
    language: string,
    debug: boolean,
): Promise<void> {
    const response = await authFetch("/v1/air/device/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            device_id: deviceId,
            output_mode: outputMode,
            config: { hotkeys, language, debug },
        }),
    });
    if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
            const data = await response.json();
            if (data?.error) message = data.error;
        } catch {
            // ignore non-JSON error body
        }
        throw new Error(message);
    }
}

"""The Android project of one institution's app (NEX-699, D299): the web app in the school's name, icon and colours.

It is a Trusted Web Activity: the installed app opens the same web app, so there is no second code to keep up to date.
"""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from xml.sax.saxutils import escape

from PIL import Image

ICON_SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
_TOP = """plugins { id("com.android.application") version "8.13.0" apply false }
"""
_SETTINGS = """pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "nexus-app"
include(":app")
"""
_APP = """plugins { id("com.android.application") }

android {
    namespace = "%(bundle_id)s"
    compileSdk = 36
    defaultConfig {
        applicationId = "%(bundle_id)s"
        minSdk = 23
        targetSdk = 36
        versionCode = %(number)d
        versionName = "%(version)s"
    }
    // Without a signing config the bundle stays unsigned: OpenBao signs it afterwards.
    buildTypes { release { isMinifyEnabled = false } }
}

dependencies { implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0") }
"""
_MANIFEST = """<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:usesCleartextTraffic="false"
        android:theme="@android:style/Theme.Translucent.NoTitleBar">
        <meta-data android:name="asset_statements" android:resource="@string/asset_statements" />
        <activity
            android:name="com.google.androidbrowserhelper.trusted.LauncherActivity"
            android:exported="true"
            android:label="@string/short_name">
            <meta-data android:name="android.support.customtabs.trusted.DEFAULT_URL"
                android:value="@string/start_url" />
            <meta-data android:name="android.support.customtabs.trusted.STATUS_BAR_COLOR"
                android:resource="@color/theme" />
            <meta-data android:name="android.support.customtabs.trusted.NAVIGATION_BAR_COLOR"
                android:resource="@color/background" />
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="@string/host" />
            </intent-filter>
        </activity>
    </application>
</manifest>
"""


@dataclass(frozen=True)
class AppProject:
    bundle_id: str
    app_name: str
    short_name: str
    version: str
    number: int
    #: The public address of the web app.
    address: str
    #: `#RRGGBB` for the light and the dark look.
    theme: tuple[str, str]
    background: tuple[str, str]
    icon: bytes


def _text(value: str) -> str:
    """A text of an Android resource: XML first, then the signs Android itself reads."""
    text = escape(value).replace("\\", "\\\\").replace("'", "\\'").replace('"', '\\"').replace("\n", " ")
    return f"\\{text}" if text[:1] in ("@", "?") else text


def _strings(rows: dict[str, str]) -> str:
    lines = "".join(f'    <string name="{name}" translatable="false">{_text(v)}</string>\n' for name, v in rows.items())
    return f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n{lines}</resources>\n'


def _colours(theme: str, background: str) -> str:
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        f'    <color name="theme">{theme}</color>\n    <color name="background">{background}</color>\n</resources>\n'
    )


def write_project(app: AppProject, folder: Path) -> None:
    address = urlsplit(app.address)
    if address.scheme != "https" or not address.hostname:
        raise ValueError("an app needs the public https address of this server (NEXUS_APP_PUBLIC_URL)")
    origin = f"https://{address.netloc}"
    statement = (
        '[{"relation": ["delegate_permission/common.handle_all_urls"], '
        f'"target": {{"namespace": "web", "site": "{origin}"}}}}]'
    )
    texts = {
        "app_name": app.app_name,
        "short_name": app.short_name,
        "host": address.hostname,
        "start_url": f"{origin}/",
        "asset_statements": statement,
    }
    main = folder / "app" / "src" / "main"
    files = {
        folder / "settings.gradle.kts": _SETTINGS,
        folder / "build.gradle.kts": _TOP,
        folder / "gradle.properties": "android.useAndroidX=true\n",
        folder / "app" / "build.gradle.kts": _APP
        % {"bundle_id": app.bundle_id, "number": app.number, "version": app.version},
        main / "AndroidManifest.xml": _MANIFEST,
        main / "res" / "values" / "strings.xml": _strings(texts),
        main / "res" / "values" / "colors.xml": _colours(app.theme[0], app.background[0]),
        main / "res" / "values-night" / "colors.xml": _colours(app.theme[1], app.background[1]),
    }
    folder.mkdir(parents=True)  # never into a folder that is already there
    for path, content in files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    with Image.open(BytesIO(app.icon)) as icon:
        for density, size in ICON_SIZES.items():
            place = main / "res" / f"mipmap-{density}"
            place.mkdir()
            icon.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS).save(place / "ic_launcher.png")

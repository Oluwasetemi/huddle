use gpui_kit::{
    actions, px, size, App, AppContext as _, Bounds, KeyBinding, Menu, MenuItem, QuitMode,
    TitlebarOptions, WindowBackgroundAppearance, WindowBounds, WindowOptions,
};
use huddle_ui::RootView;
use std::sync::Arc;

actions!(huddle, [Quit]);

fn window_icon() -> Arc<image::RgbaImage> {
    Arc::new(
        image::load_from_memory(include_bytes!("../assets/app-icon.png"))
            .expect("failed to load application icon")
            .into_rgba8(),
    )
}

fn main() {
    gpui_kit::application()
        .with_assets(gpui_kit::assets::Assets)
        .with_quit_mode(QuitMode::LastWindowClosed)
        .run(|cx: &mut App| {
            gpui_kit::init(cx);

            cx.on_action(|_: &Quit, cx| cx.quit());
            cx.bind_keys([
                KeyBinding::new("cmd-q", Quit, None),
                KeyBinding::new("ctrl-q", Quit, None),
            ]);
            cx.set_menus([Menu::new("Huddle").items([MenuItem::action("Quit Huddle", Quit)])]);

            open_main_window(cx);
            cx.activate(true);
        });
}

fn open_main_window(cx: &mut App) {
    let bounds = Bounds::centered(None, size(px(1120.), px(740.)), cx);

    gpui_kit::open_window(
        WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            window_min_size: Some(size(px(780.), px(520.))),
            window_background: WindowBackgroundAppearance::Blurred,
            app_id: Some("com.huddle.desktop".into()),
            icon: Some(window_icon()),
            titlebar: Some(TitlebarOptions {
                title: Some("Huddle".into()),
                appears_transparent: true,
                ..Default::default()
            }),
            ..Default::default()
        },
        cx,
        |window, cx| {
            window.set_background_appearance(WindowBackgroundAppearance::Blurred);
            let root = cx.new(|cx| RootView::new(window, cx));
            root.update(cx, |root, cx| root.restore_saved_session(cx));
            root
        },
    )
    .expect("failed to open Huddle window");
}

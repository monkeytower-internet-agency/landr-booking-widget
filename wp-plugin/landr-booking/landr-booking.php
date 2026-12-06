<?php
/**
 * Plugin Name: LANDR Booking
 * Plugin URI:  https://github.com/monkeytower-internet-agency/landr-booking-widget
 * Description: Embeds the LANDR booking widget via the [landr_booking token="..."] shortcode. Widget origin is configurable under Settings → LANDR Booking.
 * Version:     0.6.0
 * Author:      Monkeytower Internet Agency
 * License:     MIT
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'LANDR_BOOKING_DEFAULT_SRC', 'https://bw.landr.de/' );
define( 'LANDR_BOOKING_OPTION', 'landr_booking_widget_origin' );
define( 'LANDR_BOOKING_LANG_RE', '/^[a-zA-Z]{2,3}([-_][a-zA-Z0-9]{2,8})?$/' );

/**
 * Return the configured widget origin (with a trailing slash), falling back
 * to the bundled default when the option is unset or blank.
 */
function landr_booking_get_origin() {
    $raw = trim( (string) get_option( LANDR_BOOKING_OPTION, '' ) );
    if ( $raw === '' ) {
        return LANDR_BOOKING_DEFAULT_SRC;
    }
    return rtrim( $raw, '/' ) . '/';
}

/**
 * [landr_booking token="<widget_token>" group="optional-category-slug" product="optional-slug" lang="auto" height="800" src="https://..."]
 *
 * `token=` is the opaque, rotatable per-operator widget token (landr-il9f).
 * It is emitted as the `?w=<token>` URL parameter so the widget can resolve
 * the operator server-side without exposing the operator slug.
 *
 * `group=` scopes the embed to one product category (a product_groups
 * slug) AND all of its nested sub-categories — the API resolves the
 * subtree server-side (landr-up1b). `product=` pins a single product.
 * Pass at most one of the two; when both are given, `product=` deep-links
 * to the product (the `group=` filter is still forwarded but the widget
 * lands directly on the product).
 *
 * `catalog=` (landr-4a5j) overrides the first-step layout: "expanded" lists
 * ALL products grouped under category headers (no drill-in); "categories"
 * forces the tile entrance. Omitted → the operator's dashboard setting,
 * else the tile entrance (unchanged default). Mirrors the widget's
 * ?catalog= URL param exactly.
 *
 * `start="dates"` (landr-6eita) is only meaningful together with `product=`:
 * it skips the product-detail step and opens the widget straight on the
 * date picker (forwarded as ?start=dates). Any other value is ignored.
 *
 * `lang=` (0.6.0) tells the widget which language the host page is in,
 * forwarded as ?lang=<code>. "auto" (default) follows the page's locale via
 * determine_locale(), which TranslatePress / WPML / Polylang filter on the
 * frontend, so a German page sends ?lang=de-DE. "off" (or empty) sends
 * nothing and the widget follows the visitor's browser. Any other value
 * (e.g. "de") is sent as-is when it looks like a language tag. The widget
 * still only shows the languages the operator offers.
 *
 * The shortcode's `src=` attribute always wins so individual pages can pin a
 * specific origin (handy when testing a preview deploy). When omitted, the
 * value from Settings → LANDR Booking is used.
 */
function landr_booking_shortcode( $atts ) {
    $atts = shortcode_atts(
        array(
            'token'   => '',
            'group'   => '',
            'product' => '',
            'catalog' => '',
            'start'   => '',
            'lang'    => 'auto',
            'height'  => '800',
            'src'     => '',
        ),
        $atts,
        'landr_booking'
    );

    if ( empty( $atts['token'] ) ) {
        return '<p><em>LANDR booking: missing required "token" attribute.</em></p>';
    }

    // Convention (landr-il9f): widget URL param is ?w=<widget_token>.
    $query = array( 'w' => $atts['token'] );
    if ( ! empty( $atts['group'] ) ) {
        $query['group'] = $atts['group'];
    }
    if ( ! empty( $atts['product'] ) ) {
        $query['product'] = $atts['product'];
    }
    if ( ! empty( $atts['catalog'] ) ) {
        $query['catalog'] = $atts['catalog'];
    }
    if ( $atts['start'] === 'dates' ) {
        $query['start'] = 'dates';
    }
    $lang = landr_booking_resolve_lang( $atts['lang'] );
    if ( $lang !== '' ) {
        $query['lang'] = $lang;
    }

    $base = $atts['src'] !== '' ? rtrim( $atts['src'], '/' ) . '/' : landr_booking_get_origin();
    $url  = $base . '?' . http_build_query( $query );

    $height_px = (int) $atts['height'];
    if ( $height_px <= 0 ) {
        $height_px = 800;
    }

    $iframe = sprintf(
        '<iframe src="%s" class="landr-booking-frame" style="width:100%%;height:%dpx;border:none;" loading="lazy" allow="payment" title="LANDR booking widget"></iframe>',
        esc_url( $url ),
        $height_px
    );

    return $iframe . landr_booking_resize_listener_once();
}
add_shortcode( 'landr_booking', 'landr_booking_shortcode' );

/**
 * The widget's ?lang= value for a shortcode lang= attribute, or '' for none:
 * "auto" → the page locale (de_DE / de_DE_formal → de-DE), "off"/empty → '', anything else
 * passed through when it matches LANDR_BOOKING_LANG_RE.
 */
function landr_booking_resolve_lang( $lang ) {
    $lang = trim( (string) $lang );
    if ( $lang === '' || strtolower( $lang ) === 'off' ) {
        return '';
    }
    if ( strtolower( $lang ) === 'auto' ) {
        $lang = function_exists( 'determine_locale' ) ? determine_locale() : get_locale();
        // de_DE_formal → de_DE: the widget only needs language + region.
        $lang = implode( '_', array_slice( explode( '_', (string) $lang ), 0, 2 ) );
    }
    $lang = str_replace( '_', '-', (string) $lang );
    return preg_match( LANDR_BOOKING_LANG_RE, $lang ) ? $lang : '';
}

/* -------------------------------------------------------------------------
 * Auto-resize: listen for landr:resize postMessages from embedded widgets
 * and grow/shrink the iframe to fit (landr-6eita). The configured height=
 * stays the initial height until the first message arrives; a widget deploy
 * that never posts (older builds) keeps working at that fixed height.
 *
 * landr-tkgx8.3 (0.5.1): the listener is printed INLINE, right after the
 * first shortcode's iframe (static flag: once per request), so it is
 * registered before the iframe can post and does not depend on the theme
 * calling wp_footer AFTER the shortcode renders — page builders (Thrive
 * Architect) may render the shortcode late or bypass wp_footer entirely.
 * wp_footer still prints it as a fallback for builders that strip inline
 * scripts from shortcode output; the script itself carries a window-level
 * guard, so whichever copy runs first registers the one listener.
 * ---------------------------------------------------------------------- */

function landr_booking_resize_listener_once() {
    static $printed = false;
    if ( $printed ) {
        return '';
    }
    $printed = true;
    add_action( 'wp_footer', 'landr_booking_print_resize_listener' );
    return landr_booking_resize_listener_script();
}

function landr_booking_print_resize_listener() {
    echo landr_booking_resize_listener_script(); // phpcs:ignore WordPress.Security.EscapeOutput -- static markup.
}

/**
 * The listener <script>. No blank lines inside: some builders run wpautop
 * over shortcode output, which would wrap them in <p>.
 */
function landr_booking_resize_listener_script() {
    return <<<'HTML'
<script>
(function () {
    if (window.landrBookingResizeListener) {
        return;
    }
    window.landrBookingResizeListener = true;
    window.addEventListener('message', function (event) {
        if (!event.data) {
            return;
        }
        var type = event.data.type;
        if (type !== 'landr:resize' && type !== 'landr:scroll-into-view') {
            return;
        }
        var height = event.data.height;
        if (type === 'landr:resize' && (typeof height !== 'number' || !isFinite(height) || height <= 0)) {
            return;
        }
        var frames = document.getElementsByClassName('landr-booking-frame');
        for (var i = 0; i < frames.length; i++) {
            var frame = frames[i];
            if (frame.contentWindow !== event.source) {
                continue;
            }
            var frameOrigin;
            try {
                frameOrigin = new URL(frame.src, window.location.href).origin;
            } catch (e) {
                continue;
            }
            if (event.origin !== frameOrigin) {
                continue;
            }
            if (type === 'landr:scroll-into-view') {
                // New step: bring the top of the widget into view if it is not.
                var rect = frame.getBoundingClientRect();
                if (rect.top < 0 || rect.top > window.innerHeight) {
                    frame.scrollIntoView({ block: 'start' });
                }
            } else {
                frame.style.height = height + 'px';
            }
            break;
        }
    });
})();
</script>
HTML;
}

/* -------------------------------------------------------------------------
 * Settings page: Settings → LANDR Booking
 * ---------------------------------------------------------------------- */

function landr_booking_register_settings() {
    register_setting(
        'landr_booking',
        LANDR_BOOKING_OPTION,
        array(
            'type'              => 'string',
            'sanitize_callback' => 'landr_booking_sanitize_origin',
            'default'           => '',
        )
    );

    add_settings_section(
        'landr_booking_main',
        __( 'Widget origin', 'landr-booking' ),
        'landr_booking_section_intro',
        'landr-booking'
    );

    add_settings_field(
        LANDR_BOOKING_OPTION,
        __( 'Widget URL', 'landr-booking' ),
        'landr_booking_origin_field',
        'landr-booking',
        'landr_booking_main'
    );
}
add_action( 'admin_init', 'landr_booking_register_settings' );

function landr_booking_section_intro() {
    echo '<p>';
    esc_html_e(
        'URL of the LANDR booking widget host. Leave blank to use the bundled default (https://bw.landr.de/). Set to a preview deploy (e.g. https://dev.landr-booking-widget.pages.dev/) to test against the dev widget.',
        'landr-booking'
    );
    echo '</p>';
}

function landr_booking_origin_field() {
    $value = (string) get_option( LANDR_BOOKING_OPTION, '' );
    printf(
        '<input type="url" name="%1$s" id="%1$s" value="%2$s" class="regular-text" placeholder="%3$s" />',
        esc_attr( LANDR_BOOKING_OPTION ),
        esc_attr( $value ),
        esc_attr( LANDR_BOOKING_DEFAULT_SRC )
    );
    echo '<p class="description">';
    esc_html_e( 'Must be a full https:// URL. A trailing slash is added automatically.', 'landr-booking' );
    echo '</p>';
}

function landr_booking_sanitize_origin( $value ) {
    $value = trim( (string) $value );
    if ( $value === '' ) {
        return '';
    }
    $url = esc_url_raw( $value, array( 'http', 'https' ) );
    if ( $url === '' ) {
        add_settings_error(
            LANDR_BOOKING_OPTION,
            'landr_booking_invalid_url',
            __( 'Widget URL must be a valid http(s):// URL. Keeping the previous value.', 'landr-booking' ),
            'error'
        );
        return get_option( LANDR_BOOKING_OPTION, '' );
    }
    return $url;
}

function landr_booking_add_settings_page() {
    add_options_page(
        __( 'LANDR Booking', 'landr-booking' ),
        __( 'LANDR Booking', 'landr-booking' ),
        'manage_options',
        'landr-booking',
        'landr_booking_render_settings_page'
    );
}
add_action( 'admin_menu', 'landr_booking_add_settings_page' );

function landr_booking_render_settings_page() {
    if ( ! current_user_can( 'manage_options' ) ) {
        return;
    }
    ?>
    <div class="wrap">
        <h1><?php echo esc_html( get_admin_page_title() ); ?></h1>
        <form action="options.php" method="post">
            <?php
            settings_fields( 'landr_booking' );
            do_settings_sections( 'landr-booking' );
            submit_button();
            ?>
        </form>
        <h2><?php esc_html_e( 'Shortcode', 'landr-booking' ); ?></h2>
        <p>
            <code>[landr_booking token="&lt;widget_token&gt;"]</code>
            &mdash;
            <?php
            printf(
                /* translators: %s is the current widget origin URL */
                esc_html__( 'currently iframes %s', 'landr-booking' ),
                '<code>' . esc_html( landr_booking_get_origin() ) . '</code>'
            );
            ?>
        </p>
        <p>
            <?php esc_html_e( 'The token= attribute is the opaque widget token from the Dashboard → Embed generator. It maps to ?w=&lt;token&gt; in the iframe src.', 'landr-booking' ); ?>
        </p>
        <p>
            <?php esc_html_e( 'Optional attributes:', 'landr-booking' ); ?>
            <code>group="courses"</code>
            <?php esc_html_e( '(scope to one category + its sub-categories)', 'landr-booking' ); ?>,
            <code>product="open-water"</code>
            <?php esc_html_e( '(deep-link to a single product)', 'landr-booking' ); ?>,
            <code>start="dates"</code>
            <?php esc_html_e( '(with product=, open on the date picker instead of the product detail step)', 'landr-booking' ); ?>,
            <code>lang="auto"</code>
            <?php esc_html_e( '(default: the widget follows the page language, e.g. from TranslatePress, WPML or Polylang; lang="off" lets it follow the visitor\'s browser instead; lang="de" pins one language)', 'landr-booking' ); ?>,
            <code>height="800"</code>,
            <code>src="https://..."</code>.
        </p>
    </div>
    <?php
}
